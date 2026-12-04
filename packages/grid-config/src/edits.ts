/**
 * Bulk edits: one operation over many cells (set, add, subtract, multiply, divide), the amount as
 * typed (1.5k, 2M, 1,250), and what each cell becomes.
 */

export type EditOp = 'set' | 'add' | 'subtract' | 'multiply' | 'divide';
export const EDIT_OPS: readonly EditOp[] = ['set', 'add', 'subtract', 'multiply', 'divide'];
export const EDIT_SYMBOLS: Readonly<Record<EditOp, string>> = { set: '=', add: '+', subtract: '−', multiply: '×', divide: '÷' };

const SCALE: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 };

/** An amount as typed: `12.5`, `-3`, `1,250`, and with shorthand `1.5k`, `2M`, `1b`. */
export function parseAmount(text: string, shorthand = true): number | undefined {
  const m = /^\s*([+-]?(?:\d[\d,]*(?:\.\d*)?|\.\d+))\s*([kmb])?\s*$/i.exec(text);
  if (!m || (m[2] && !shorthand)) return undefined;
  const n = Number(m[1]!.replace(/,/g, '')) * (m[2] ? SCALE[m[2].toLowerCase()]! : 1);
  return Number.isFinite(n) ? n : undefined;
}

/** What a cell becomes, or why it can't take the edit. Results drop float noise (101.2 × 1.01 = 102.212). */
export function applyEdit(op: EditOp, current: unknown, value: number | string): { value: number | string } | { refused: string } {
  if (op === 'set') return typeof current === 'number' && typeof value !== 'number' ? { refused: 'not a number' } : { value };
  if (typeof current !== 'number' || !Number.isFinite(current) || typeof value !== 'number') return { refused: 'not a number' };
  if (op === 'divide' && value === 0) return { refused: 'divide by zero' };
  const out = op === 'add' ? current + value : op === 'subtract' ? current - value : op === 'multiply' ? current * value : current / value;
  return { value: +out.toPrecision(15) };
}

/** `× 1.01`, `+ 1,000`, `= "Buy"`. */
export const describeEdit = (op: EditOp, value: number | string) => `${EDIT_SYMBOLS[op]} ${typeof value === 'number' ? value.toLocaleString('en-US', { maximumFractionDigits: 10 }) : `“${value}”`}`;
