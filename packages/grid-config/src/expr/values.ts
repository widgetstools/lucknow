/** Values as the expression language sees them: numbers, text, booleans, dates as epoch ms. */

export type ExprType = 'number' | 'text' | 'boolean' | 'date' | 'any';

/** A spreadsheet-style error value (#DIV/0!, #VALUE!, #N/A). Thrown inside, shown as its code. */
export class ExprError extends Error {
  constructor(
    readonly code: '#DIV/0!' | '#VALUE!' | '#N/A' | '#NUM!',
    detail?: string,
  ) {
    super(detail ?? code);
  }
  override toString() {
    return this.code;
  }
}

export const isBlank = (v: unknown) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));

export function toNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  if (isBlank(v)) return 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string') {
    const n = Number(v.trim());
    if (!Number.isNaN(n)) return n;
  }
  throw new ExprError('#VALUE!', `“${String(v)}” is not a number`);
}

/** A number for aggregates, or null for blanks and text they skip. */
export function numberOrNull(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v instanceof Date) return v.getTime();
  return null;
}

export function toText(v: unknown): string {
  if (isBlank(v)) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

export function toBoolean(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (isBlank(v)) return false;
  if (typeof v === 'number') return v !== 0;
  const t = String(v).trim().toUpperCase();
  if (t === 'TRUE') return true;
  if (t === 'FALSE') return false;
  throw new ExprError('#VALUE!', `“${String(v)}” is not TRUE or FALSE`);
}

export function toDate(v: unknown): number {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    if (!Number.isNaN(t)) return t;
  }
  throw new ExprError('#VALUE!', `“${String(v)}” is not a date`);
}

/** The key a value groups under: text ignores case, as spreadsheet criteria do. */
export const groupKey = (v: unknown) => (isBlank(v) ? '' : typeof v === 'string' ? v.toLowerCase() : v instanceof Date ? String(v.getTime()) : String(v));

/** Spreadsheet comparison: numbers by value, text ignoring case; blanks equal 0 and "". */
export function compare(a: unknown, b: unknown): number {
  const numeric = (v: unknown) => typeof v === 'number' || typeof v === 'boolean' || v instanceof Date;
  if ((numeric(a) || isBlank(a)) && (numeric(b) || isBlank(b))) return Math.sign(toNumber(a) - toNumber(b));
  const x = toText(a).toLowerCase();
  const y = toText(b).toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

/** LIKE and criteria wildcards: % or * any run, _ or ? one character; ignores case. */
export function wildcard(pattern: string): RegExp {
  const body = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/[%*]/g, '.*').replace(/[_?]/g, '.');
  return new RegExp(`^${body}$`, 'is');
}
