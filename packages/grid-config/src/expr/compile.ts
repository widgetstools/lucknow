import { aggregateKey, type AggregateEngine, type AggregateFilter, type AggregateFn, type AggregateReader, type AggregateSpec } from './aggregates';
import { ExprSyntaxError, parse, type ExprIssue, type Node } from './syntax';
import { compare, ExprError, groupKey, isBlank, toBoolean, toDate, toNumber, toText, wildcard, type ExprType } from './values';

/** A column an expression can name, by its header name or its id. */
export interface ExprColumn {
  id: string;
  name: string;
  type?: ExprType;
}

/** What compiled expressions read at run time. Everything is optional for checking alone. */
export interface ExprEnv<Row = any> {
  columns: readonly ExprColumn[];
  /** A column's value in a row. Default: `row[colId]`. */
  value?: (colId: string, row: Row) => unknown;
  /** Whole-book aggregates. Without it an aggregate evaluates to #N/A. */
  aggregates?: AggregateEngine<Row>;
  now?: () => number;
  /** Row facts for ROW_INDEX, IS_SELECTED, IS_EDITED, PREV and UPDATED_WITHIN. */
  row?: {
    index?: (row: Row) => number;
    selected?: (row: Row) => boolean;
    edited?: (row: Row) => boolean;
    previous?: (colId: string, row: Row) => unknown;
    updatedAt?: (colId: string, row: Row) => number | undefined;
  };
}

export interface CompiledExpr<Row = any> {
  ok: true;
  type: ExprType;
  /** The value for a row; a spreadsheet error comes back as an `ExprError`, never thrown. */
  run: (row: Row) => unknown;
  /** Column ids read from the row itself. */
  columns: string[];
  /** Aggregate keys it reads: when one changes, refresh what uses this expression. */
  aggregates: string[];
  /** Reads the clock (NOW, TODAY, AGE, UPDATED_WITHIN): refresh it on a timer. */
  volatile: boolean;
}
export interface FailedExpr {
  ok: false;
  issues: ExprIssue[];
}

type Ev = (row: any) => unknown;
interface Built {
  type: ExprType;
  ev: Ev;
  /** No column, clock or aggregate: the same for every row. */
  constant: boolean;
}

/* ───────────── Function catalogue ───────────── */

export interface ExprFunction {
  name: string;
  family: 'Logic' | 'Math' | 'Text' | 'Date and time' | 'Change' | 'Book aggregates' | 'Conditional aggregates' | 'Row';
  signature: string;
  doc: string;
  returns: ExprType;
}

const fn = (family: ExprFunction['family'], signature: string, returns: ExprType, doc: string): ExprFunction => ({
  name: signature.slice(0, signature.indexOf('(')),
  family,
  signature,
  doc,
  returns,
});

/** Every function, for completion and docs. */
export const FUNCTIONS: readonly ExprFunction[] = [
  fn('Logic', 'IF(condition, then, [else])', 'any', 'One value when the condition holds, another when not.'),
  fn('Logic', 'IFS(condition1, value1, …)', 'any', 'The value of the first condition that holds.'),
  fn('Logic', 'SWITCH(value, match1, result1, …, [default])', 'any', 'The result for the first match.'),
  fn('Logic', 'AND(a, b, …)', 'boolean', 'TRUE when every argument holds.'),
  fn('Logic', 'OR(a, b, …)', 'boolean', 'TRUE when any argument holds.'),
  fn('Logic', 'NOT(value)', 'boolean', 'The opposite.'),
  fn('Logic', 'IFERROR(value, fallback)', 'any', 'The fallback when the value is an error such as #DIV/0!.'),
  fn('Logic', 'ISBLANK(value)', 'boolean', 'TRUE for an empty value.'),
  fn('Math', 'ABS(number)', 'number', 'The number without its sign.'),
  fn('Math', 'ROUND(number, [digits])', 'number', 'Rounded to the digits after the point (default 0).'),
  fn('Math', 'FLOOR(number, [step])', 'number', 'Down to a multiple of step (default 1).'),
  fn('Math', 'CEILING(number, [step])', 'number', 'Up to a multiple of step (default 1).'),
  fn('Math', 'MIN(a, b, …)', 'number', 'The smallest; MIN([Column]) is the book’s smallest.'),
  fn('Math', 'MAX(a, b, …)', 'number', 'The largest; MAX([Column]) is the book’s largest.'),
  fn('Math', 'MOD(number, divisor)', 'number', 'The remainder.'),
  fn('Math', 'SQRT(number)', 'number', 'The square root.'),
  fn('Math', 'POWER(number, power)', 'number', 'The number raised to a power, as ^.'),
  fn('Text', 'LEN(text)', 'number', 'The number of characters.'),
  fn('Text', 'LEFT(text, [count])', 'text', 'The first characters (default 1).'),
  fn('Text', 'RIGHT(text, [count])', 'text', 'The last characters (default 1).'),
  fn('Text', 'MID(text, start, count)', 'text', 'Characters from a position, counting from 1.'),
  fn('Text', 'UPPER(text)', 'text', 'In capitals.'),
  fn('Text', 'LOWER(text)', 'text', 'In lower case.'),
  fn('Text', 'TRIM(text)', 'text', 'Without spaces at either end.'),
  fn('Text', 'CONCAT(a, b, …)', 'text', 'Joined together, as &.'),
  fn('Text', 'TEXT(value, format)', 'text', 'A number as text: "0.00", "#,##0", "0.0%".'),
  fn('Text', 'FIND(part, text)', 'number', 'Where part starts in text, from 1; #VALUE! when absent.'),
  fn('Text', 'CONTAINS(text, part)', 'boolean', 'TRUE when text contains part, ignoring case.'),
  fn('Date and time', 'NOW()', 'date', 'This moment.'),
  fn('Date and time', 'TODAY()', 'date', 'Midnight today.'),
  fn('Date and time', 'DATE(year, month, day)', 'date', 'A date.'),
  fn('Date and time', 'YEAR(date)', 'number', 'The year.'),
  fn('Date and time', 'MONTH(date)', 'number', 'The month, 1 to 12.'),
  fn('Date and time', 'DAY(date)', 'number', 'The day of the month.'),
  fn('Date and time', 'HOUR(date)', 'number', 'The hour, 0 to 23.'),
  fn('Date and time', 'DATEDIFF(start, end, [unit])', 'number', 'Time from start to end in "d", "h", "m" or "s" (default "d").'),
  fn('Date and time', 'AGE(date)', 'number', 'Time since the date, in milliseconds: compare with 5m, 2h, 1d.'),
  fn('Change', 'PREV([Column])', 'any', 'This row’s value before its last update.'),
  fn('Change', 'CHANGE([Column])', 'number', 'This row’s value minus its value before the last update.'),
  fn('Change', 'PCT_CHANGE([Column])', 'number', 'The last update’s change as a fraction of the old value.'),
  fn('Change', 'UPDATED_WITHIN([Column], duration)', 'boolean', 'TRUE when the column changed within the duration, as 5s.'),
  fn('Book aggregates', 'SUM([Column], [scope])', 'number', 'Total of a column across the whole book. Scope: BOOK (default) or VISIBLE.'),
  fn('Book aggregates', 'AVERAGE([Column], [scope])', 'number', 'Average of a column’s numbers.'),
  fn('Book aggregates', 'COUNT([Column], [scope])', 'number', 'How many rows have a number in the column.'),
  fn('Book aggregates', 'COUNTA([Column], [scope])', 'number', 'How many rows have any value in the column.'),
  fn('Book aggregates', 'MEDIAN([Column], [scope])', 'number', 'The middle value.'),
  fn('Book aggregates', 'STDEV([Column], [scope])', 'number', 'The sample standard deviation.'),
  fn('Book aggregates', 'PERCENTILE([Column], k, [scope])', 'number', 'The k-th percentile, k from 0 to 1.'),
  fn('Book aggregates', 'RANK(value, [Column], [scope])', 'number', 'Where the value ranks in the column, 1 for the largest.'),
  fn('Conditional aggregates', 'SUMIF([Range], criteria, [[Sum range]])', 'number', 'Total where the range meets the criteria: "SELL", ">100", [@Symbol].'),
  fn('Conditional aggregates', 'SUMIFS([Sum range], [Range1], criteria1, …)', 'number', 'Total where every range meets its criteria.'),
  fn('Conditional aggregates', 'COUNTIF([Range], criteria)', 'number', 'How many rows meet the criteria.'),
  fn('Conditional aggregates', 'COUNTIFS([Range1], criteria1, …)', 'number', 'How many rows meet every criteria.'),
  fn('Conditional aggregates', 'AVERAGEIF([Range], criteria, [[Average range]])', 'number', 'Average where the range meets the criteria.'),
  fn('Conditional aggregates', 'MAXIFS([Max range], [Range1], criteria1, …)', 'number', 'Largest where every range meets its criteria.'),
  fn('Conditional aggregates', 'MINIFS([Min range], [Range1], criteria1, …)', 'number', 'Smallest where every range meets its criteria.'),
  fn('Row', 'IS_SELECTED()', 'boolean', 'TRUE when the row is selected.'),
  fn('Row', 'IS_EDITED()', 'boolean', 'TRUE when the row has been edited.'),
  fn('Row', 'ROW_INDEX()', 'number', 'The row’s position, from 1.'),
];
const BY_NAME = new Map(FUNCTIONS.map((f) => [f.name, f]));

/** Scalar functions: [min args, max args, argument type (last one repeats), implementation]. */
const SCALAR: Record<string, [number, number, ExprType[], (a: unknown[], env: ExprEnv) => unknown]> = {
  NOT: [1, 1, ['boolean'], ([x]) => !toBoolean(x)],
  ISBLANK: [1, 1, ['any'], ([x]) => isBlank(x)],
  ABS: [1, 1, ['number'], ([x]) => Math.abs(toNumber(x))],
  ROUND: [1, 2, ['number'], ([x, d]) => round(toNumber(x), toNumber(d ?? 0))],
  FLOOR: [1, 2, ['number'], ([x, s]) => Math.floor(toNumber(x) / step(s)) * step(s)],
  CEILING: [1, 2, ['number'], ([x, s]) => Math.ceil(toNumber(x) / step(s)) * step(s)],
  MIN: [1, 255, ['number'], (a) => Math.min(...a.map(toNumber))],
  MAX: [1, 255, ['number'], (a) => Math.max(...a.map(toNumber))],
  MOD: [2, 2, ['number'], ([x, d]) => {
    const n = toNumber(d);
    if (!n) throw new ExprError('#DIV/0!');
    return toNumber(x) - n * Math.floor(toNumber(x) / n);
  }],
  SQRT: [1, 1, ['number'], ([x]) => {
    if (toNumber(x) < 0) throw new ExprError('#NUM!', 'Square root of a negative number');
    return Math.sqrt(toNumber(x));
  }],
  POWER: [2, 2, ['number'], ([x, p]) => toNumber(x) ** toNumber(p)],
  LEN: [1, 1, ['text'], ([t]) => toText(t).length],
  LEFT: [1, 2, ['text', 'number'], ([t, n]) => toText(t).slice(0, toNumber(n ?? 1))],
  RIGHT: [1, 2, ['text', 'number'], ([t, n]) => {
    const k = toNumber(n ?? 1);
    return k > 0 ? toText(t).slice(-k) : '';
  }],
  MID: [3, 3, ['text', 'number', 'number'], ([t, s, n]) => toText(t).substr(toNumber(s) - 1, toNumber(n))],
  UPPER: [1, 1, ['text'], ([t]) => toText(t).toUpperCase()],
  LOWER: [1, 1, ['text'], ([t]) => toText(t).toLowerCase()],
  TRIM: [1, 1, ['text'], ([t]) => toText(t).trim()],
  CONCAT: [1, 255, ['any'], (a) => a.map(toText).join('')],
  TEXT: [2, 2, ['number', 'text'], ([x, f]) => formatText(toNumber(x), toText(f))],
  FIND: [2, 2, ['text', 'text'], ([part, t]) => {
    const i = toText(t).indexOf(toText(part));
    if (i < 0) throw new ExprError('#VALUE!', 'Not found');
    return i + 1;
  }],
  CONTAINS: [2, 2, ['text', 'text'], ([t, part]) => toText(t).toLowerCase().includes(toText(part).toLowerCase())],
  NOW: [0, 0, [], (_, env) => (env.now ?? Date.now)()],
  TODAY: [0, 0, [], (_, env) => new Date((env.now ?? Date.now)()).setHours(0, 0, 0, 0)],
  DATE: [3, 3, ['number'], ([y, m, d]) => new Date(toNumber(y), toNumber(m) - 1, toNumber(d)).getTime()],
  YEAR: [1, 1, ['date'], ([d]) => new Date(toDate(d)).getFullYear()],
  MONTH: [1, 1, ['date'], ([d]) => new Date(toDate(d)).getMonth() + 1],
  DAY: [1, 1, ['date'], ([d]) => new Date(toDate(d)).getDate()],
  HOUR: [1, 1, ['date'], ([d]) => new Date(toDate(d)).getHours()],
  DATEDIFF: [2, 3, ['date', 'date', 'text'], ([a, b, u]) => (toDate(b) - toDate(a)) / unitMs(toText(u ?? 'd'))],
  AGE: [1, 1, ['date'], ([d], env) => (env.now ?? Date.now)() - toDate(d)],
};
const VOLATILE = new Set(['NOW', 'TODAY', 'AGE', 'UPDATED_WITHIN']);

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
const step = (s: unknown) => (s === undefined ? 1 : toNumber(s) || 1);
function unitMs(u: string) {
  const ms = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 }[u.toLowerCase()];
  if (!ms) throw new ExprError('#VALUE!', 'Unit is "d", "h", "m" or "s"');
  return ms;
}
function formatText(x: number, f: string) {
  const pct = f.includes('%');
  const decimals = f.includes('.') ? (f.split('.')[1]!.match(/0/g) ?? []).length : 0;
  const v = pct ? x * 100 : x;
  const s = f.includes(',') ? v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : v.toFixed(decimals);
  return pct ? `${s}%` : s;
}

/** Book aggregates: the function each name runs, and where its arguments are. */
const AGGREGATES: Record<string, { fn: AggregateFn; shape: 'column' | 'percentile' | 'rank' | 'if' | 'ifs' | 'countifs' }> = {
  SUM: { fn: 'SUM', shape: 'column' },
  AVERAGE: { fn: 'AVERAGE', shape: 'column' },
  COUNT: { fn: 'COUNT', shape: 'column' },
  COUNTA: { fn: 'COUNTA', shape: 'column' },
  MIN: { fn: 'MIN', shape: 'column' },
  MAX: { fn: 'MAX', shape: 'column' },
  MEDIAN: { fn: 'MEDIAN', shape: 'column' },
  STDEV: { fn: 'STDEV', shape: 'column' },
  PERCENTILE: { fn: 'PERCENTILE', shape: 'percentile' },
  RANK: { fn: 'RANK', shape: 'rank' },
  SUMIF: { fn: 'SUM', shape: 'if' },
  AVERAGEIF: { fn: 'AVERAGE', shape: 'if' },
  COUNTIF: { fn: 'ROWS', shape: 'if' },
  SUMIFS: { fn: 'SUM', shape: 'ifs' },
  MAXIFS: { fn: 'MAX', shape: 'ifs' },
  MINIFS: { fn: 'MIN', shape: 'ifs' },
  COUNTIFS: { fn: 'ROWS', shape: 'countifs' },
};

/* ───────────── Suggestions ───────────── */

function distance(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]!;
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length]!;
}
function closest(name: string, candidates: readonly string[]) {
  const n = name.toLowerCase();
  let best: string | undefined;
  let score = Math.max(2, Math.floor(n.length / 3)) + 1;
  for (const c of candidates) {
    const s = distance(n, c.toLowerCase());
    if (s < score) [best, score] = [c, s];
  }
  return best;
}

/* ───────────── Compiler ───────────── */

/** Parses, type-checks and compiles an expression; every mistake comes back with its place. */
export function compileExpr<Row = any>(src: string, env: ExprEnv<Row>): CompiledExpr<Row> | FailedExpr {
  let tree: Node;
  try {
    tree = parse(src);
  } catch (e) {
    if (e instanceof ExprSyntaxError) return { ok: false, issues: [e.issue] };
    throw e;
  }
  const issues: ExprIssue[] = [];
  const columns = new Set<string>();
  const aggregates = new Set<string>();
  let volatile = false;
  const byName = new Map<string, ExprColumn>();
  for (const c of env.columns) byName.set(c.id.toLowerCase(), c);
  for (const c of env.columns) byName.set(c.name.toLowerCase(), c);
  const value = env.value ?? ((id: string, row: any) => row?.[id]);

  const DEAD: Built = { type: 'any', ev: () => null, constant: true };
  const issue = (n: Node, message: string, fix?: ExprIssue['fix']): Built => {
    issues.push({ from: n.from, to: n.to, message, fix });
    return { type: 'any', ev: () => null, constant: true };
  };
  // Text where a number or date is needed is a mistake; everything else converts.
  const want = (b: Built, type: ExprType, n: Node, what: string) => {
    if (b.type === 'text' && (type === 'number' || type === 'date')) issue(n, `${what} needs ${type === 'number' ? 'a number' : 'a date'}, not text`);
  };

  function column(n: Extract<Node, { k: 'col' }>): ExprColumn | null {
    const c = byName.get(n.name.toLowerCase());
    if (c) return c;
    const guess = closest(
      n.name,
      env.columns.map((x) => x.name),
    );
    issue(n, `Unknown column [${n.name}]`, guess ? { label: `Change to [${guess}]`, insert: `[${n.self ? '@' : ''}${guess}]` } : undefined);
    return null;
  }

  function rowColumn(n: Extract<Node, { k: 'col' }>): Built {
    const c = column(n);
    if (!c) return { type: 'any', ev: () => null, constant: true };
    columns.add(c.id);
    const id = c.id;
    return { type: c.type ?? 'any', ev: (row) => value(id, row), constant: false };
  }

  /** A bare [Column] naming a whole column inside an aggregate. */
  function range(n: Node | undefined, call: Node, what: string): string | null {
    if (!n || n.k !== 'col' || n.self) {
      issue(n ?? call, `${what} must be a column, like [Notional]`);
      return null;
    }
    return column(n)?.id ?? null;
  }

  function aggregate(n: Extract<Node, { k: 'call' }>): Built {
    const { fn: aggFn, shape } = AGGREGATES[n.name]!;
    const args = [...n.args];
    const last = args.at(-1);
    const scope = last?.k === 'scope' ? (args.pop(), last.v) : 'BOOK';
    for (const a of args) if (a.k === 'scope') issue(a, `${a.v} goes last`);
    const spec: AggregateSpec = { fn: aggFn, scope };
    const rowKeys: Ev[] = [];
    let rankOf: Ev | undefined;

    const criteria = (rangeId: string | null, c: Node | undefined) => {
      if (!c) return void issue(n, `${n.name} needs a criteria after each range`);
      if (c.k === 'col' && !c.self) return void issue(c, `Use [@${c.name}] for this row’s value`, { label: `Change to [@${c.name}]`, insert: `[@${c.name}]` });
      const b = build(c);
      if (!rangeId) return;
      if (b.constant) {
        let v: unknown;
        try {
          v = b.ev(null);
        } catch {
          return void issue(c, 'This criteria is an error');
        }
        const m = typeof v === 'string' ? /^(<=|>=|<>|=|<|>)(.*)$/s.exec(v) : null;
        const operand = m ? m[2]! : v;
        const parsed = typeof operand === 'string' && operand.trim() !== '' && !Number.isNaN(Number(operand)) ? Number(operand) : operand;
        const op = (m ? m[1] : typeof v === 'string' && /[*?]/.test(v) ? 'like' : '=') as AggregateFilter['op'];
        (spec.filters ??= []).push({ column: rangeId, op, value: parsed });
      } else {
        (spec.buckets ??= []).push(rangeId);
        rowKeys.push(b.ev);
      }
    };

    switch (shape) {
      case 'column':
        if (args.length !== 1) return issue(n, `${n.name} takes one column and an optional scope: ${n.name}([Column], VISIBLE)`);
        spec.column = range(args[0], n, n.name) ?? undefined;
        break;
      case 'percentile': {
        spec.column = range(args[0], n, 'PERCENTILE') ?? undefined;
        const k = args[1] && build(args[1]);
        if (!k || !k.constant || args.length !== 2) return issue(n, 'PERCENTILE takes a column and a fixed k from 0 to 1');
        spec.k = toNumber(k.ev(null));
        if (spec.k < 0 || spec.k > 1) return issue(args[1]!, 'k is from 0 to 1');
        break;
      }
      case 'rank': {
        if (args.length !== 2) return issue(n, 'RANK takes a value and a column: RANK([@Price], [Price])');
        const x = build(args[0]!);
        want(x, 'number', args[0]!, 'RANK');
        rankOf = x.ev;
        spec.column = range(args[1], n, 'RANK’s second argument') ?? undefined;
        break;
      }
      case 'if':
        if (args.length < 2 || args.length > 3) return issue(n, `${n.name} takes a range, a criteria and ${aggFn === 'ROWS' ? 'nothing else' : 'an optional column'}`);
        if (aggFn === 'ROWS' && args.length === 3) return issue(args[2]!, 'COUNTIF takes a range and a criteria');
        {
          const r = range(args[0], n, `${n.name}’s range`);
          criteria(r, args[1]);
          spec.column = (args[2] ? range(args[2], n, `${n.name}’s third argument`) : r) ?? undefined;
          if (aggFn === 'ROWS') delete spec.column;
        }
        break;
      case 'ifs':
      case 'countifs': {
        const pairs = shape === 'ifs' ? args.slice(1) : args;
        if (shape === 'ifs') spec.column = range(args[0], n, `${n.name}’s first argument`) ?? undefined;
        if (!pairs.length || pairs.length % 2) return issue(n, `${n.name} needs range and criteria pairs`);
        for (let i = 0; i < pairs.length; i += 2) criteria(range(pairs[i], n, 'Each range'), pairs[i + 1]);
        break;
      }
    }

    const key = aggregateKey(spec);
    aggregates.add(key);
    const engine = env.aggregates;
    let reader: AggregateReader | undefined;
    const read = () => (reader ??= engine?.use(spec));
    const bucketOf = rowKeys.length ? (row: unknown) => rowKeys.map((k) => groupKey(k(row))).join('\u0001') : () => '';
    return {
      type: 'number',
      constant: false,
      ev: (row) => {
        const r = read();
        if (!r) throw new ExprError('#N/A', 'Aggregates need the grid');
        return r.get(bucketOf(row), rankOf ? toNumber(rankOf(row)) : undefined);
      },
    };
  }

  function call(n: Extract<Node, { k: 'call' }>): Built {
    const name = n.name;
    // MIN and MAX of one whole column (and a scope) are book aggregates; of values, scalar.
    const oneColumn = n.args[0]?.k === 'col' && !n.args[0].self && (n.args.length === 1 || (n.args.length === 2 && n.args[1]!.k === 'scope'));
    const isAggregate = name in AGGREGATES && (oneColumn || (name !== 'MIN' && name !== 'MAX'));
    if (isAggregate) return aggregate(n);
    if (!BY_NAME.has(name)) {
      const guess = closest(name, [...BY_NAME.keys()]);
      return issue(n, `Unknown function ${name}`, guess ? { label: `Change to ${guess}`, insert: guess } : undefined);
    }
    const args = n.args.map((a) => (a.k === 'scope' ? issue(a, `${a.v} only goes in an aggregate such as SUM`) : build(a)));
    const constant = args.every((a) => a.constant) && !VOLATILE.has(name);
    if (VOLATILE.has(name)) volatile = true;
    const evs = args.map((a) => a.ev);
    // A wrong argument count is reported once, with the signature.
    const arity = (min: number, max: number) => {
      if (args.length >= min && args.length <= max) return false;
      const count = min === max ? `${min}` : max === 255 ? `at least ${min}` : `${min} to ${max}`;
      issue(n, `${name} takes ${count} argument${max === 1 ? '' : 's'}: ${BY_NAME.get(name)!.signature}`);
      return true;
    };
    const lazy = (type: ExprType, ev: Ev): Built => ({ type, ev, constant });
    const union = (bs: Built[]) => (bs.every((b) => b.type === bs[0]?.type) ? (bs[0]?.type ?? 'any') : 'any');

    switch (name) {
      case 'IF': {
        if (arity(2, 3)) return DEAD;
        const [c, t, e] = evs as [Ev, Ev, Ev | undefined];
        return lazy(union(args.slice(1)), (row) => (toBoolean(c(row)) ? t(row) : e ? e(row) : false));
      }
      case 'IFS':
        if (args.length < 2 || args.length % 2) return issue(n, 'IFS takes condition and value pairs');
        return lazy(union(args.filter((_, i) => i % 2)), (row) => {
          for (let i = 0; i < evs.length; i += 2) if (toBoolean(evs[i]!(row))) return evs[i + 1]!(row);
          throw new ExprError('#N/A', 'No condition held');
        });
      case 'SWITCH':
        if (args.length < 3) return issue(n, 'SWITCH takes a value, then match and result pairs');
        return lazy('any', (row) => {
          const v = evs[0]!(row);
          for (let i = 1; i + 1 < evs.length; i += 2) if (compare(v, evs[i]!(row)) === 0) return evs[i + 1]!(row);
          if (evs.length % 2 === 0) return evs.at(-1)!(row);
          throw new ExprError('#N/A', 'No match');
        });
      case 'AND':
      case 'OR':
        if (!args.length) return issue(n, `${name} needs at least one argument`);
        return lazy('boolean', name === 'AND' ? (row) => evs.every((e) => toBoolean(e(row))) : (row) => evs.some((e) => toBoolean(e(row))));
      case 'IFERROR': {
        if (arity(2, 2)) return DEAD;
        const [x, f] = evs as [Ev, Ev];
        return lazy(union(args), (row) => {
          try {
            return x(row);
          } catch (e) {
            if (e instanceof ExprError) return f(row);
            throw e;
          }
        });
      }
      case 'PREV':
      case 'CHANGE':
      case 'PCT_CHANGE':
      case 'UPDATED_WITHIN': {
        const a = n.args[0];
        if (!a || a.k !== 'col') return issue(n, `${name} takes a column, like ${name}([Price])`);
        const c = column(a);
        if (!c) return issue(a, 'Unknown column');
        columns.add(c.id);
        const id = c.id;
        const hooks = env.row ?? {};
        const prev = (row: unknown) => hooks.previous?.(id, row as Row);
        if (name === 'UPDATED_WITHIN') {
          volatile = true;
          if (arity(2, 2)) return DEAD;
          const d = evs[1]!;
          return lazy('boolean', (row) => {
            const at = hooks.updatedAt?.(id, row);
            return at !== undefined && (env.now ?? Date.now)() - at <= toNumber(d(row));
          });
        }
        if (arity(1, 1)) return DEAD;
        if (name === 'PREV') return lazy(c.type ?? 'any', prev);
        return lazy('number', (row) => {
          const before = prev(row);
          if (before === undefined) return 0;
          const diff = toNumber(value(id, row)) - toNumber(before);
          if (name === 'CHANGE') return diff;
          if (!toNumber(before)) throw new ExprError('#DIV/0!');
          return diff / Math.abs(toNumber(before));
        });
      }
      case 'IS_SELECTED':
      case 'IS_EDITED':
      case 'ROW_INDEX': {
        if (arity(0, 0)) return DEAD;
        const r = env.row ?? {};
        const get = name === 'ROW_INDEX' ? (row: Row) => (r.index?.(row) ?? -1) + 1 : name === 'IS_SELECTED' ? (row: Row) => !!r.selected?.(row) : (row: Row) => !!r.edited?.(row);
        return { type: name === 'ROW_INDEX' ? 'number' : 'boolean', ev: get as Ev, constant: false };
      }
    }

    const [min, max, types, impl] = SCALAR[name]!;
    if (arity(min, max)) return DEAD;
    args.forEach((a, i) => want(a, types[Math.min(i, types.length - 1)] ?? 'any', n.args[i]!, name));
    const e = env;
    return { type: BY_NAME.get(name)!.returns, constant, ev: (row) => impl(evs.map((f) => f(row)), e) };
  }

  function build(n: Node): Built {
    switch (n.k) {
      case 'num':
        return { type: 'number', ev: () => n.v, constant: true };
      case 'str':
        return { type: 'text', ev: () => n.v, constant: true };
      case 'bool':
        return { type: 'boolean', ev: () => n.v, constant: true };
      case 'scope':
        return issue(n, `${n.v} only goes in an aggregate such as SUM([Notional], ${n.v})`);
      case 'col':
        return rowColumn(n);
      case 'call':
        return call(n);
      case 'un': {
        const x = build(n.x);
        if (n.op === '-') {
          want(x, 'number', n.x, 'Minus');
          return { type: 'number', ev: (row) => -toNumber(x.ev(row)), constant: x.constant };
        }
        return { type: 'boolean', ev: (row) => !toBoolean(x.ev(row)), constant: x.constant };
      }
      case 'in': {
        const x = build(n.x);
        const items = n.list.map(build);
        return { type: 'boolean', constant: x.constant && items.every((i) => i.constant), ev: (row) => items.some((i) => compare(x.ev(row), i.ev(row)) === 0) !== n.not };
      }
      case 'between': {
        const [x, lo, hi] = [build(n.x), build(n.lo), build(n.hi)];
        return {
          type: 'boolean',
          constant: x.constant && lo.constant && hi.constant,
          ev: (row) => {
            const v = x.ev(row);
            return (compare(v, lo.ev(row)) >= 0 && compare(v, hi.ev(row)) <= 0) !== n.not;
          },
        };
      }
      case 'like': {
        const [x, p] = [build(n.x), build(n.pattern)];
        const fixed = p.constant ? wildcard(toText(p.ev(null))) : null;
        return { type: 'boolean', constant: x.constant && p.constant, ev: (row) => (fixed ?? wildcard(toText(p.ev(row)))).test(toText(x.ev(row))) !== n.not };
      }
      case 'bin': {
        const a = build(n.a);
        const b = build(n.b);
        const constant = a.constant && b.constant;
        const A = a.ev;
        const B = b.ev;
        switch (n.op) {
          case 'AND':
            return { type: 'boolean', constant, ev: (row) => toBoolean(A(row)) && toBoolean(B(row)) };
          case 'OR':
            return { type: 'boolean', constant, ev: (row) => toBoolean(A(row)) || toBoolean(B(row)) };
          case '&':
            return { type: 'text', constant, ev: (row) => toText(A(row)) + toText(B(row)) };
          case '=':
            return { type: 'boolean', constant, ev: (row) => compare(A(row), B(row)) === 0 };
          case '<>':
            return { type: 'boolean', constant, ev: (row) => compare(A(row), B(row)) !== 0 };
          case '<':
            return { type: 'boolean', constant, ev: (row) => compare(A(row), B(row)) < 0 };
          case '<=':
            return { type: 'boolean', constant, ev: (row) => compare(A(row), B(row)) <= 0 };
          case '>':
            return { type: 'boolean', constant, ev: (row) => compare(A(row), B(row)) > 0 };
          case '>=':
            return { type: 'boolean', constant, ev: (row) => compare(A(row), B(row)) >= 0 };
        }
        want(a, 'number', n.a, `“${n.op}”`);
        want(b, 'number', n.b, `“${n.op}”`);
        // Dates: date − date is a duration in ms; date ± number is a date.
        const type: ExprType = (n.op === '+' || n.op === '-') && (a.type === 'date') !== (b.type === 'date') ? 'date' : 'number';
        switch (n.op) {
          case '+':
            return { type, constant, ev: (row) => toNumber(A(row)) + toNumber(B(row)) };
          case '-':
            return { type, constant, ev: (row) => toNumber(A(row)) - toNumber(B(row)) };
          case '*':
            return { type, constant, ev: (row) => toNumber(A(row)) * toNumber(B(row)) };
          case '/':
            return {
              type,
              constant,
              ev: (row) => {
                const d = toNumber(B(row));
                if (!d) throw new ExprError('#DIV/0!', 'Division by zero');
                return toNumber(A(row)) / d;
              },
            };
          default:
            return { type, constant, ev: (row) => toNumber(A(row)) ** toNumber(B(row)) };
        }
      }
    }
  }

  const root = build(tree);
  if (issues.length) return { ok: false, issues };
  const ev = root.ev;
  return {
    ok: true,
    type: root.type,
    columns: [...columns],
    aggregates: [...aggregates],
    volatile,
    run: (row) => {
      try {
        return ev(row);
      } catch (e) {
        if (e instanceof ExprError) return e;
        if (e instanceof RangeError || e instanceof TypeError) return new ExprError('#VALUE!', e.message);
        throw e;
      }
    },
  };
}

/** Checks an expression without running it: its type, or every mistake with its place and fix. */
export function checkExpr(src: string, columns: readonly ExprColumn[]): { type: ExprType; issues: [] } | { type?: undefined; issues: ExprIssue[] } {
  const r = compileExpr(src, { columns });
  return r.ok ? { type: r.type, issues: [] } : { issues: r.issues };
}
