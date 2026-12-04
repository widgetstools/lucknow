import { describe, expect, it } from 'vitest';

import { LayoutController, applyOp, diffLayouts, emptyLayout, explainOp, parseOp, type Op } from '../src';

const names: Record<string, string> = { price: 'Price', qty: 'Qty' };
const ctx = { columnName: (id: string) => names[id] };

describe('column inspector operations', () => {
  it('sets and clears header settings', () => {
    const op: Op = { op: 'header.update', columns: ['price'], patch: { label: 'Px', icon: { name: 'dollar', position: 'after' } } };
    let l = applyOp(emptyLayout(), op);
    expect(l.columns.price?.header).toEqual({ label: 'Px', icon: { name: 'dollar', position: 'after' } });
    expect(explainOp(op, ctx)).toBe('Price: header text “Px”, dollar icon after the label');
    l = applyOp(l, { op: 'header.update', columns: ['price'], patch: { label: null, icon: null } });
    expect(l.columns).toEqual({});
  });

  it('keeps cell parts only when there is more than the value', () => {
    let l = applyOp(emptyLayout(), { op: 'cells.setParts', columns: ['price'], parts: ['change', 'value', 'bar'] });
    expect(l.columns.price?.cells?.parts).toEqual(['change', 'value', 'bar']);
    expect(explainOp({ op: 'cells.setParts', columns: ['price'], parts: ['change', 'value'] }, ctx)).toBe('Price: cell parts change arrow and value');
    l = applyOp(l, { op: 'cells.setParts', columns: ['price'], parts: ['value'] });
    expect(l.columns).toEqual({});
    expect(() => parseOp({ op: 'cells.setParts', columns: ['price'], parts: ['bar'] })).toThrow();
    expect(() => parseOp({ op: 'header.update', columns: ['price'], patch: { parts: ['sort', 'sort'] } })).toThrow();
  });

  it('describes the new format keys', () => {
    const op: Op = {
      op: 'format.update',
      columns: ['qty'],
      patch: { border: ['left', 'right'], borderStyle: 'dashed', weight: 600, scale: 'M', negative: 'parens', suffix: ' bp', textCase: 'upper' },
    };
    expect(explainOp(op, ctx)).toBe(
      'Qty: left and right border, dashed border, semibold, in millions, negatives in parentheses, suffix “ bp”, uppercase',
    );
  });

  it('replaces and resets a whole column as one undo step', () => {
    const c = new LayoutController({ columnName: ctx.columnName });
    c.apply([
      { op: 'format.update', columns: ['price'], patch: { bold: true } },
      { op: 'header.update', columns: ['price'], patch: { tooltip: 'Limit price' } },
    ]);
    c.apply({ op: 'column.set', columns: ['price'], column: { cells: { parts: ['value', 'badge'] } } });
    expect(c.layout.columns.price).toEqual({ cells: { parts: ['value', 'badge'] } });
    c.apply({ op: 'column.reset', columns: ['price'] });
    expect(c.layout.columns).toEqual({});
    expect(c.undoLabel).toBe('Price: reset to default');
    c.undo();
    c.undo();
    expect(c.layout.columns.price?.header?.tooltip).toBe('Limit price');
  });

  it('lists header and cell part changes', () => {
    const a = applyOp(emptyLayout(), { op: 'header.update', columns: ['price'], patch: { label: 'Px' } });
    const b = applyOp(a, { op: 'cells.setParts', columns: ['price'], parts: ['value', 'bar'] });
    expect(diffLayouts(emptyLayout(), b, ctx)).toEqual([
      { kind: 'changed', subject: 'Price header', detail: 'header text “Px”' },
      { kind: 'changed', subject: 'Price cell parts', detail: 'value, bar' },
    ]);
  });
});
