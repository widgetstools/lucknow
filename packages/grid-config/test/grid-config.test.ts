import { describe, expect, it, vi } from 'vitest';

import {
  LayoutController,
  applyOp,
  changedColumns,
  emptyLayout,
  explainOp,
  opSchema,
  parseLayout,
  parseOp,
  type Op,
} from '../src';

const names: Record<string, string> = { price: 'Price', qty: 'Qty', side: 'Side', pnl: 'P&L' };
const columnName = (id: string) => names[id];

describe('operations', () => {
  it('updates a format and keeps untouched columns identical', () => {
    const a = applyOp(emptyLayout(), { op: 'format.update', columns: ['qty'], patch: { bold: true } });
    const b = applyOp(a, { op: 'format.update', columns: ['price'], patch: { align: 'right', decimals: 2 } });
    expect(b.columns.price?.format).toEqual({ align: 'right', decimals: 2 });
    expect(b.columns.qty).toBe(a.columns.qty);
    expect(changedColumns(a, b)).toEqual(['price']);
  });

  it('removes a key with null and drops the column once its format is empty', () => {
    const a = applyOp(emptyLayout(), { op: 'format.update', columns: ['price'], patch: { bold: true } });
    const b = applyOp(a, { op: 'format.update', columns: ['price'], patch: { bold: null } });
    expect(b.columns).toEqual({});
  });

  it('returns the same layout when nothing changes', () => {
    const a = applyOp(emptyLayout(), { op: 'format.update', columns: ['price'], patch: { bold: true } });
    expect(applyOp(a, { op: 'format.update', columns: ['price'], patch: { bold: true } })).toBe(a);
    expect(applyOp(a, { op: 'format.clearHeader', columns: ['price'] })).toBe(a);
  });

  it('formats headers separately from cells', () => {
    const a = applyOp(emptyLayout(), { op: 'format.updateHeader', columns: ['price'], patch: { italic: true } });
    expect(a.columns.price?.format).toEqual({ header: { italic: true } });
    const b = applyOp(a, { op: 'format.clearHeader', columns: ['price'] });
    expect(b.columns).toEqual({});
  });

  it('sets, clears and clears all', () => {
    let l = applyOp(emptyLayout(), { op: 'format.set', columns: ['price', 'qty'], format: { italic: true } });
    expect(Object.keys(l.columns)).toEqual(['price', 'qty']);
    l = applyOp(l, { op: 'format.set', columns: ['qty'], format: null });
    expect(Object.keys(l.columns)).toEqual(['price']);
    expect(applyOp(l, { op: 'format.clearAll' }).columns).toEqual({});
  });
});

describe('validation', () => {
  it('refuses colors that could inject CSS', () => {
    for (const color of ['url(https://x)', 'red; } body { display:none', 'image-set(a)', 'attr(title)']) {
      expect(() => parseOp({ op: 'format.update', columns: ['price'], patch: { color } })).toThrow();
    }
    expect(() =>
      parseOp({ op: 'format.update', columns: ['price'], patch: { color: 'var(--positive, #16a34a)' } }),
    ).not.toThrow();
  });

  it('refuses unknown operations, unknown keys and values out of range', () => {
    expect(opSchema.safeParse({ op: 'format.explode', columns: ['a'] }).success).toBe(false);
    expect(opSchema.safeParse({ op: 'format.update', columns: ['a'], patch: { blink: true } }).success).toBe(false);
    expect(opSchema.safeParse({ op: 'format.update', columns: ['a'], patch: { fontSize: 400 } }).success).toBe(false);
    expect(opSchema.safeParse({ op: 'format.update', columns: [], patch: { bold: true } }).success).toBe(false);
  });

  it('checks whole layouts', () => {
    expect(parseLayout({ schemaVersion: 1, columns: { price: { format: { bold: true } } } }).columns.price).toBeDefined();
    expect(() => parseLayout({ schemaVersion: 2, columns: {} })).toThrow();
    expect(() => parseLayout({ schemaVersion: 1, columns: { price: { format: { color: 'url(x)' } } } })).toThrow();
  });
});

describe('explain', () => {
  it('says what an operation does in plain words', () => {
    const op: Op = { op: 'format.update', columns: ['price', 'qty'], patch: { bold: true, align: 'right', decimals: 2 } };
    expect(explainOp(op, { columnName })).toBe('Price and Qty: bold, aligned right, 2 decimals');
  });

  it('names colors from design tokens and shortens long column lists', () => {
    const op: Op = {
      op: 'format.update',
      columns: ['price', 'qty', 'side', 'pnl'],
      patch: { background: 'color-mix(in oklab, var(--primary, #f59e0b) 22%, transparent)', color: null },
    };
    expect(explainOp(op, { columnName })).toBe('Price, Qty and 2 more: primary tint fill, default text color');
  });

  it('falls back to column ids', () => {
    expect(explainOp({ op: 'format.clearHeader', columns: ['venue'] })).toBe('Venue: header format cleared');
  });
});

describe('LayoutController', () => {
  const bold: Op = { op: 'format.update', columns: ['price'], patch: { bold: true } };
  const right: Op = { op: 'format.update', columns: ['qty'], patch: { align: 'right' } };

  it('undoes and redoes with labels, and reports the columns that changed', () => {
    const c = new LayoutController({ columnName });
    const listener = vi.fn();
    c.subscribe(listener);

    c.apply(bold);
    c.apply(right);
    expect(c.undoLabel).toBe('Qty: aligned right');

    expect(c.undo()?.columns).toEqual(['qty']);
    expect(c.layout.columns.qty).toBeUndefined();
    expect(c.redoLabel).toBe('Qty: aligned right');

    c.redo();
    expect(c.layout.columns.qty?.format).toEqual({ align: 'right' });
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('treats several operations as one step and ignores no-ops', () => {
    const c = new LayoutController();
    c.apply([bold, right], 'Auto format');
    expect(c.undoLabel).toBe('Auto format');
    expect(c.apply(bold)).toBeUndefined();
    c.undo();
    expect(c.layout.columns).toEqual({});
    expect(c.canUndo).toBe(false);
  });

  it('clears redo after a new change and caps history', () => {
    const c = new LayoutController({ historyLimit: 2 });
    c.apply(bold);
    c.undo();
    c.apply(right);
    expect(c.canRedo).toBe(false);
    c.apply({ op: 'format.update', columns: ['side'], patch: { italic: true } });
    c.apply({ op: 'format.update', columns: ['pnl'], patch: { italic: true } });
    c.undo();
    c.undo();
    expect(c.canUndo).toBe(false);
    expect(Object.keys(c.layout.columns)).toEqual(['qty']);
  });

  it('tracks unsaved changes, and discard can be undone', () => {
    const c = new LayoutController();
    expect(c.dirty).toBe(false);
    c.apply(bold);
    expect(c.dirty).toBe(true);
    c.markSaved();
    expect(c.dirty).toBe(false);
    c.apply(right);
    c.discard();
    expect(c.layout.columns.qty).toBeUndefined();
    expect(c.dirty).toBe(false);
    c.undo();
    expect(c.layout.columns.qty).toBeDefined();
  });

  it('checks operations from outside before applying them', () => {
    const c = new LayoutController();
    expect(() => c.apply({ op: 'format.update', columns: ['price'], patch: { color: 'url(x)' } } as Op)).toThrow();
    expect(c.layout.columns).toEqual({});
  });

  it('loads a layout and clears history', () => {
    const c = new LayoutController();
    c.apply(bold);
    c.load({ schemaVersion: 1, columns: { side: { format: { italic: true } } } });
    expect(c.canUndo).toBe(false);
    expect(c.dirty).toBe(false);
    expect(Object.keys(c.layout.columns)).toEqual(['side']);
  });
});
