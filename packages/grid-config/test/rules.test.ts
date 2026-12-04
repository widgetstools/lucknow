import { describe, expect, it } from 'vitest';

import { LayoutController, applyOp, diffLayouts, emptyLayout, parseLayout, parseOp, type Op, type Rule } from '../src';

const names: Record<string, string> = { qty: 'Qty', price: 'Price', notional: 'Notional' };
const columnName = (id: string) => names[id];
const large: Rule = { id: 'large', name: 'Large sells', target: 'row', when: '[Notional] >= 1000000 AND [Side] = "SELL"', style: { background: 'var(--negative)' } };
const share: Op = { op: 'calc.add', id: 'share', name: 'Book share', expression: '[Notional] / SUM([Notional])', after: 'notional' };

describe('calculated columns', () => {
  it('adds, updates and removes, taking the column’s look and group place with it', () => {
    const a = applyOp(emptyLayout(), share);
    expect(a.calculated).toEqual({ share: { name: 'Book share', expression: '[Notional] / SUM([Notional])', after: 'notional' } });
    expect(applyOp(a, share)).toBe(a);
    const b = [
      { op: 'calc.update', id: 'share', expression: '[Notional] / SUM([Notional], VISIBLE)' },
      { op: 'format.update', columns: ['share'], patch: { numberStyle: 'bps' } },
      { op: 'group.create', group: 'g', label: 'G', columns: ['share', 'qty'] },
    ].reduce((l, op) => applyOp(l, op as Op), a);
    expect(b.calculated?.share?.expression).toBe('[Notional] / SUM([Notional], VISIBLE)');
    const c = applyOp(b, { op: 'calc.remove', id: 'share' });
    expect(c.calculated).toBeUndefined();
    expect(c.columns.share).toBeUndefined();
    expect(c.groups?.g?.columns).toEqual(['qty']);
  });

  it('refuses expressions that don’t parse, from any source', () => {
    expect(() => parseOp({ ...share, expression: '[Notional] /' })).toThrow('Expression ends too early');
    expect(() => parseLayout({ ...emptyLayout(), rules: [{ ...large, when: 'AND' }] })).toThrow();
  });
});

describe('rules', () => {
  it('adds, updates, reorders, toggles and removes, in words', () => {
    const c = new LayoutController({ columnName });
    c.apply({ op: 'rule.add', rule: large });
    expect(c.undoLabel).toBe('Rule “Large sells” added');
    c.apply({ op: 'rule.add', rule: { id: 'up', name: 'Price up', target: 'cells', columns: ['price'], when: 'CHANGE([Price]) > 0', style: { color: 'var(--positive)' } }, index: 0 });
    expect(c.layout.rules?.map((r) => r.id)).toEqual(['up', 'large']);
    c.apply({ op: 'rule.update', id: 'large', patch: { style: { bold: true, background: null }, stop: true, columns: ['qty'] } });
    expect(c.undoLabel).toBe('Rule “Large sells”: columns Qty, bold, no fill, stops later rules');
    expect(c.layout.rules?.[1]).toEqual({ ...large, style: { bold: true }, stop: true, columns: ['qty'] });
    c.apply({ op: 'rule.reorder', ids: ['large'] });
    expect(c.layout.rules?.map((r) => r.id)).toEqual(['large', 'up']);
    c.apply({ op: 'rule.toggle', id: 'up', on: false });
    expect(c.undoLabel).toBe('Rule “Price up” switched off');
    expect(c.layout.rules?.[1]?.off).toBe(true);
    expect(c.apply({ op: 'rule.toggle', id: 'up', on: false })).toBeUndefined();
    c.apply({ op: 'rule.remove', id: 'up' });
    expect(c.undoLabel).toBe('Rule “Price up” deleted');
    expect(diffLayouts(emptyLayout(), c.layout, { columnName })).toEqual([{ kind: 'added', subject: 'Rule “Large sells”', detail: large.when }]);
    c.apply([{ op: 'rule.remove', id: 'large' }]);
    expect(c.layout.rules).toBeUndefined();
  });
});
