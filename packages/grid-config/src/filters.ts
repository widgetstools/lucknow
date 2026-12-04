/**
 * Typed filters: what a floating filter reads, as the filter model AG Grid's Number and Date filters
 * take. Numbers: `>100`, `>=1.5k`, `<0`, `=5`, `!=5`, `100-150`, `100..150`, `-5..5`, a bare number.
 * Dates: `2025-03-14`, `>2025-01-01`, `2025`, `Q1 2025`, `Mar 2025`, `2025-03`, `today`, `yesterday`,
 * `this week`, `this month`, `this year`, `last 6 months`, `last 7 days`, `2025-01-01..2025-03-31`.
 * Ranges include both ends.
 */
import { parseAmount } from './edits';

export type FilterKind = 'number' | 'date';
export type FilterModel = Record<string, unknown>;
/** A filter model, `null` to clear, or why the text can't be read. */
export type FilterParse = { model: FilterModel | null } | { error: string };

const OPS: Record<string, string> = { '>': 'greaterThan', '>=': 'greaterThanOrEqual', '<': 'lessThan', '<=': 'lessThanOrEqual', '=': 'equals', '==': 'equals', '!=': 'notEqual', '<>': 'notEqual' };
const SYMBOLS: Record<string, string> = { greaterThan: '>', greaterThanOrEqual: '>=', lessThan: '<', lessThanOrEqual: '<=', equals: '=', notEqual: '!=' };
const COMPARE = /^(>=|<=|<>|!=|==|>|<|=)\s*(.+)$/;
const RANGE = /^(.+?)\s*(?:\.\.|\s+to\s+)\s*(.+)$/i;
const DASH_RANGE = /^(\d[\d,.]*[kmb]?)\s*-\s*(\d[\d,.]*[kmb]?)$/i;

/** Reads typed text as a filter model for a Number or Date filter. */
export function parseFilterText(text: string, kind: FilterKind, today = new Date()): FilterParse {
  const t = text.trim();
  if (!t) return { model: null };
  return kind === 'number' ? parseNumber(t) : parseDate(t, today);
}

function parseNumber(t: string): FilterParse {
  const num = (s: string) => parseAmount(s);
  const cmp = COMPARE.exec(t);
  if (cmp) {
    const n = num(cmp[2]!);
    return n === undefined ? { error: `“${cmp[2]}” is not a number` } : { model: { filterType: 'number', type: OPS[cmp[1]!], filter: n } };
  }
  const range = RANGE.exec(t) ?? DASH_RANGE.exec(t);
  if (range) {
    const [a, b] = [num(range[1]!), num(range[2]!)];
    if (a === undefined || b === undefined) return { error: 'A range is two numbers: 100..150' };
    return { model: numberRange(Math.min(a, b), Math.max(a, b)) };
  }
  const n = num(t);
  return n === undefined ? { error: 'Type a number, >100, <=5 or 100..150' } : { model: { filterType: 'number', type: 'equals', filter: n } };
}

const numberRange = (a: number, b: number): FilterModel => ({
  filterType: 'number',
  operator: 'AND',
  conditions: [
    { filterType: 'number', type: 'greaterThanOrEqual', filter: a },
    { filterType: 'number', type: 'lessThanOrEqual', filter: b },
  ],
});

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = (d: Date) => `${iso(d)} 00:00:00`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A period as its first and last day, or `undefined` when the text isn't one. */
function period(s: string, today: Date): [Date, Date] | undefined {
  const t = s.trim().toLowerCase();
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let m: RegExpExecArray | null;
  if (t === 'today') return [day, day];
  if (t === 'yesterday') return [addDays(day, -1), addDays(day, -1)];
  if (t === 'this week') {
    const monday = addDays(day, -((day.getDay() + 6) % 7));
    return [monday, addDays(monday, 6)];
  }
  if (t === 'this month') return [new Date(day.getFullYear(), day.getMonth(), 1), new Date(day.getFullYear(), day.getMonth() + 1, 0)];
  if (t === 'this year') return [new Date(day.getFullYear(), 0, 1), new Date(day.getFullYear(), 11, 31)];
  if ((m = /^last\s+(\d+)?\s*(day|week|month|year)s?$/.exec(t))) {
    const n = Number(m[1] ?? 1);
    const unit = m[2]!;
    const from =
      unit === 'day'
        ? addDays(day, -n)
        : unit === 'week'
          ? addDays(day, -7 * n)
          : unit === 'month'
            ? new Date(day.getFullYear(), day.getMonth() - n, day.getDate())
            : new Date(day.getFullYear() - n, day.getMonth(), day.getDate());
    return [from, day];
  }
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t))) {
    const d = new Date(+m[1]!, +m[2]! - 1, +m[3]!);
    return d.getMonth() === +m[2]! - 1 ? [d, d] : undefined;
  }
  if ((m = /^(\d{4})$/.exec(t))) return [new Date(+m[1]!, 0, 1), new Date(+m[1]!, 11, 31)];
  if ((m = /^q([1-4])\s*(\d{4})$/.exec(t))) return quarter(+m[2]!, +m[1]!);
  if ((m = /^(\d{4})\s*q([1-4])$/.exec(t))) return quarter(+m[1]!, +m[2]!);
  if ((m = /^(\d{4})-(\d{1,2})$/.exec(t))) return monthOf(+m[1]!, +m[2]! - 1);
  if ((m = /^([a-z]{3,9})\.?\s+(\d{4})$/.exec(t))) {
    const i = MONTHS.indexOf(m[1]!.slice(0, 3));
    return i < 0 ? undefined : monthOf(+m[2]!, i);
  }
  return undefined;
}

const quarter = (y: number, q: number): [Date, Date] => [new Date(y, (q - 1) * 3, 1), new Date(y, q * 3, 0)];
const monthOf = (y: number, i: number): [Date, Date] | undefined => (i < 0 || i > 11 ? undefined : [new Date(y, i, 1), new Date(y, i + 1, 0)]);

/** From the first day to the last, both included: AG Grid's date conditions compare days. */
const dateRange = (a: Date, b: Date): FilterModel =>
  iso(a) === iso(b)
    ? { filterType: 'date', type: 'equals', dateFrom: stamp(a), dateTo: null }
    : {
        filterType: 'date',
        operator: 'AND',
        conditions: [
          { filterType: 'date', type: 'greaterThan', dateFrom: stamp(addDays(a, -1)), dateTo: null },
          { filterType: 'date', type: 'lessThan', dateFrom: stamp(addDays(b, 1)), dateTo: null },
        ],
      };

function parseDate(t: string, today: Date): FilterParse {
  const cmp = COMPARE.exec(t);
  if (cmp) {
    const p = period(cmp[2]!, today);
    if (!p) return { error: `“${cmp[2]}” is not a date` };
    const op = OPS[cmp[1]!]!;
    if (op === 'equals') return { model: dateRange(p[0], p[1]) };
    // After a period is after its last day; before it, before its first.
    const at = op === 'greaterThan' || op === 'lessThanOrEqual' ? p[1] : p[0];
    return { model: { filterType: 'date', type: op, dateFrom: stamp(at), dateTo: null } };
  }
  const range = RANGE.exec(t);
  if (range) {
    const [a, b] = [period(range[1]!, today), period(range[2]!, today)];
    if (!a || !b) return { error: 'A range is two dates: 2025-01-01..2025-03-31' };
    return { model: dateRange(a[0] < b[0] ? a[0] : b[0], a[1] > b[1] ? a[1] : b[1]) };
  }
  const p = period(t, today);
  return p ? { model: dateRange(p[0], p[1]) } : { error: 'Type a date, Q1 2025, Mar 2025, last 6 months or >2025-01-01' };
}

/** A filter model as text a floating filter can show, or `undefined` when it has no short form. */
export function filterModelText(model: FilterModel | null | undefined): string | undefined {
  if (!model) return '';
  const value = (c: Record<string, unknown>) => (c.filterType === 'date' ? String(c.dateFrom ?? '').slice(0, 10) : String(c.filter));
  const conditions = model.conditions as Record<string, unknown>[] | undefined;
  if (conditions?.length === 2 && model.operator === 'AND') {
    const [a, b] = conditions as [Record<string, unknown>, Record<string, unknown>];
    if (a.type === 'greaterThanOrEqual' && b.type === 'lessThanOrEqual') return `${value(a)}..${value(b)}`;
    if (a.filterType === 'date' && a.type === 'greaterThan' && b.type === 'lessThan') {
      const from = new Date(`${value(a)}T00:00:00`);
      const to = new Date(`${value(b)}T00:00:00`);
      return `${iso(addDays(from, 1))}..${iso(addDays(to, -1))}`;
    }
    return undefined;
  }
  if (model.type === 'inRange') return model.filterType === 'date' ? `${value(model)}..${String(model.dateTo ?? '').slice(0, 10)}` : `${model.filter}..${model.filterTo}`;
  const symbol = SYMBOLS[model.type as string];
  if (!symbol) return undefined;
  return symbol === '=' ? value(model) : `${symbol}${value(model)}`;
}

const quote = (v: unknown) => (typeof v === 'number' || typeof v === 'boolean' ? String(v) : `"${String(v).replace(/"/g, '""')}"`);

/** One column's filter model as a condition, or `undefined` when it has no expression form. */
function conditionOf(col: string, m: FilterModel): string | undefined {
  const c = `[${col}]`;
  if (Array.isArray(m.conditions) && m.operator) {
    const parts = (m.conditions as FilterModel[]).map((x) => conditionOf(col, x));
    return parts.some((p) => p === undefined) ? undefined : `(${parts.join(` ${m.operator} `)})`;
  }
  if (m.filterType === 'multi') {
    const parts = ((m.filterModels as (FilterModel | null)[]) ?? []).filter((x): x is FilterModel => !!x).map((x) => conditionOf(col, x));
    return parts.length && parts.every((p) => p !== undefined) ? parts.join(' AND ') : undefined;
  }
  if (m.type === 'blank') return `ISBLANK(${c})`;
  if (m.type === 'notBlank') return `NOT ISBLANK(${c})`;
  if (m.filterType === 'set') {
    const values = ((m.values as unknown[]) ?? []).filter((v) => v != null);
    return values.length ? `${c} IN (${values.map(quote).join(', ')})` : 'FALSE';
  }
  if (m.filterType === 'number') {
    if (m.type === 'inRange') return `(${c} > ${m.filter} AND ${c} < ${m.filterTo})`;
    const symbol = SYMBOLS[m.type as string];
    return symbol && typeof m.filter === 'number' ? `${c} ${symbol === '!=' ? '<>' : symbol} ${m.filter}` : undefined;
  }
  if (m.filterType === 'text' && typeof m.filter === 'string') {
    const v = quote(m.filter.toLowerCase());
    const n = m.filter.length;
    switch (m.type) {
      case 'contains':
        return `CONTAINS(${c}, ${v})`;
      case 'notContains':
        return `NOT CONTAINS(${c}, ${v})`;
      case 'equals':
        return `LOWER(${c}) = ${v}`;
      case 'notEqual':
        return `LOWER(${c}) <> ${v}`;
      case 'startsWith':
        return `LEFT(LOWER(${c}), ${n}) = ${v}`;
      case 'endsWith':
        return `RIGHT(LOWER(${c}), ${n}) = ${v}`;
    }
  }
  return undefined;
}

/**
 * The grid's column filters as one condition (every column's filter, AND), for saving as a filter
 * pill. Columns whose filter has no expression form (dates, custom filters) are left out and listed.
 */
export function filterModelExpression(model: Readonly<Record<string, FilterModel>>, columnName: (colId: string) => string): { when?: string; skipped: string[] } {
  const parts: string[] = [];
  const skipped: string[] = [];
  for (const [colId, m] of Object.entries(model)) {
    const part = conditionOf(columnName(colId), m);
    if (part) parts.push(part);
    else skipped.push(colId);
  }
  return { ...(parts.length && { when: parts.join(' AND ') }), skipped };
}
