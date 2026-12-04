/**
 * The expression language's tokens and parse tree. The studio's editor highlights with `tokenize`
 * and lints with `parse`, the same functions the engine compiles from, so they never disagree.
 */

export type TokenType = 'num' | 'str' | 'col' | 'ident' | 'op' | '(' | ')' | ',' | 'eof' | 'error';

export interface Token {
  t: TokenType;
  /** Source text, or the column name for `col`, or the text for `str`. */
  v: string;
  from: number;
  to: number;
  /** `num`: the value, with 2% read as 0.02 and 5s, 5m, 5h, 5d as milliseconds. */
  num?: number;
  /** `col`: written [@Name], this row's value even inside an aggregate. */
  self?: boolean;
}

const DURATION = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;
const OPS = ['<=', '>=', '<>', '!=', '=', '<', '>', '+', '-', '*', '/', '^', '&'];

/** Splits an expression into tokens. Never throws: a bad character becomes an `error` token. */
export function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const from = i;
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      while (/[0-9]/.test(src[i] ?? '')) i++;
      if (src[i] === '.') for (i++; /[0-9]/.test(src[i] ?? ''); ) i++;
      let num = Number(src.slice(from, i));
      const suffix = src[i];
      if (suffix === '%') {
        num /= 100;
        i++;
      } else if (suffix && suffix in DURATION && !/[\w]/.test(src[i + 1] ?? '')) {
        num *= DURATION[suffix as keyof typeof DURATION];
        i++;
      }
      out.push({ t: 'num', v: src.slice(from, i), from, to: i, num });
    } else if (c === '"') {
      let text = '';
      for (i++; i < src.length; i++) {
        if (src[i] === '"') {
          if (src[i + 1] !== '"') break;
          i++;
        }
        text += src[i];
      }
      if (i >= src.length) out.push({ t: 'error', v: 'Text needs a closing "', from, to: i });
      else out.push({ t: 'str', v: text, from, to: ++i });
    } else if (c === '[') {
      const close = src.indexOf(']', i);
      if (close < 0) {
        out.push({ t: 'error', v: 'Column needs a closing ]', from, to: (i = src.length) });
      } else {
        const self = src[i + 1] === '@';
        out.push({ t: 'col', v: src.slice(i + (self ? 2 : 1), close).trim(), from, to: (i = close + 1), self });
      }
    } else if (/[A-Za-z_]/.test(c)) {
      while (/[\w.]/.test(src[i] ?? '')) i++;
      out.push({ t: 'ident', v: src.slice(from, i), from, to: i });
    } else if (c === '(' || c === ')' || c === ',') {
      out.push({ t: c, v: c, from, to: ++i });
    } else {
      const op = OPS.find((o) => src.startsWith(o, i));
      if (op) out.push({ t: 'op', v: op, from, to: (i += op.length) });
      else out.push({ t: 'error', v: `Unexpected “${c}”`, from, to: ++i });
    }
  }
  out.push({ t: 'eof', v: '', from: src.length, to: src.length });
  return out;
}

interface Span {
  from: number;
  to: number;
}
export type Node = Span &
  (
    | { k: 'num'; v: number }
    | { k: 'str'; v: string }
    | { k: 'bool'; v: boolean }
    | { k: 'col'; name: string; self: boolean }
    | { k: 'scope'; v: 'BOOK' | 'VISIBLE' }
    | { k: 'call'; name: string; args: Node[] }
    | { k: 'un'; op: '-' | 'NOT'; x: Node }
    | { k: 'bin'; op: string; a: Node; b: Node }
    | { k: 'in'; x: Node; list: Node[]; not: boolean }
    | { k: 'between'; x: Node; lo: Node; hi: Node; not: boolean }
    | { k: 'like'; x: Node; pattern: Node; not: boolean }
  );

/** A mistake at a place in the source, with an optional replacement that fixes it. */
export interface ExprIssue {
  from: number;
  to: number;
  message: string;
  fix?: { label: string; insert: string };
}

export class ExprSyntaxError extends Error {
  constructor(readonly issue: ExprIssue) {
    super(issue.message);
  }
}

// Binding power of infix operators; comparisons don't chain.
const INFIX: Record<string, number> = { OR: 1, AND: 2, '=': 4, '<>': 4, '!=': 4, '<': 4, '<=': 4, '>': 4, '>=': 4, '&': 5, '+': 6, '-': 6, '*': 7, '/': 7, '^': 9 };
const COMPARE = 4;
const word = (t: Token) => (t.t === 'ident' ? t.v.toUpperCase() : '');

/** Parses an expression into a tree; throws `ExprSyntaxError` at the first mistake. */
export function parse(src: string): Node {
  const tokens = tokenize(src);
  let p = 0;
  const peek = () => tokens[p]!;
  const next = () => tokens[p++]!;
  const fail = (t: Token, message: string): never => {
    throw new ExprSyntaxError({ from: t.from, to: Math.max(t.to, t.from + 1), message });
  };
  const expect = (type: TokenType, what: string) => (peek().t === type ? next() : fail(peek(), `Expected ${what}`));

  function infixOf(t: Token): string | null {
    if (t.t === 'op') return t.v;
    const w = word(t);
    return w === 'AND' || w === 'OR' ? w : null;
  }

  function list(): Node[] {
    expect('(', '(');
    const items: Node[] = [];
    if (peek().t !== ')') {
      do items.push(expr(0));
      while (peek().t === ',' && next());
    }
    expect(')', ') or ,');
    return items;
  }

  function prefix(): Node {
    const t = next();
    const w = word(t);
    switch (t.t) {
      case 'num':
        return { k: 'num', v: t.num!, from: t.from, to: t.to };
      case 'str':
        return { k: 'str', v: t.v, from: t.from, to: t.to };
      case 'col':
        if (!t.v) fail(t, 'Column name missing between [ ]');
        return { k: 'col', name: t.v, self: !!t.self, from: t.from, to: t.to };
      case 'error':
        return fail(t, t.v);
      case '(': {
        const inner = expr(0);
        const close = expect(')', ')');
        return { ...inner, from: t.from, to: close.to };
      }
      case 'op':
        if (t.v === '-' || t.v === '+') {
          const x = expr(8);
          return t.v === '-' ? { k: 'un', op: '-', x, from: t.from, to: x.to } : x;
        }
        break;
      case 'ident':
        if (peek().t === '(') {
          const args = list();
          return { k: 'call', name: w, args, from: t.from, to: tokens[p - 1]!.to };
        }
        if (w === 'TRUE' || w === 'FALSE') return { k: 'bool', v: w === 'TRUE', from: t.from, to: t.to };
        if (w === 'BOOK' || w === 'VISIBLE') return { k: 'scope', v: w, from: t.from, to: t.to };
        if (w === 'NOT') {
          const x = expr(3);
          return { k: 'un', op: 'NOT', x, from: t.from, to: x.to };
        }
        return fail(t, `Unknown name “${t.v}”. Columns go in brackets: [${t.v}]`);
    }
    return fail(t, t.t === 'eof' ? 'Expression ends too early' : `Unexpected “${t.v}”`);
  }

  function expr(min: number): Node {
    let left = prefix();
    for (;;) {
      const t = peek();
      // [x] NOT IN / NOT BETWEEN / NOT LIKE, and IN, BETWEEN, LIKE: comparisons.
      const negated = word(t) === 'NOT' && ['IN', 'BETWEEN', 'LIKE'].includes(word(tokens[p + 1]!));
      const special = word(negated ? tokens[p + 1]! : t);
      if (['IN', 'BETWEEN', 'LIKE'].includes(special) && COMPARE > min) {
        if (negated) next();
        next();
        if (special === 'IN') {
          const items = list();
          left = { k: 'in', x: left, list: items, not: negated, from: left.from, to: tokens[p - 1]!.to };
        } else if (special === 'BETWEEN') {
          const lo = expr(COMPARE + 1);
          if (word(peek()) !== 'AND') fail(peek(), 'BETWEEN needs AND, as in [Qty] BETWEEN 1 AND 10');
          next();
          const hi = expr(COMPARE + 1);
          left = { k: 'between', x: left, lo, hi, not: negated, from: left.from, to: hi.to };
        } else {
          const pattern = expr(COMPARE + 1);
          left = { k: 'like', x: left, pattern, not: negated, from: left.from, to: pattern.to };
        }
        continue;
      }
      const op = infixOf(t);
      const bp = op ? INFIX[op] : undefined;
      if (!op || bp === undefined || bp <= min) break;
      next();
      // ^ is right-associative; comparisons take a tighter right side so they don't chain.
      const b = expr(op === '^' ? bp - 1 : bp);
      left = { k: 'bin', op: op === '!=' ? '<>' : op, a: left, b, from: left.from, to: b.to };
    }
    return left;
  }

  const tree = expr(0);
  if (peek().t !== 'eof') fail(peek(), `Unexpected “${peek().v}”. Missing an operator, or a comma between arguments?`);
  return tree;
}
