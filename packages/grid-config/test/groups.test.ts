import { describe, expect, it } from 'vitest';

import { LayoutController, applyOp, diffLayouts, emptyLayout, groupOf, parseLayout, parseOp, type Layout, type Op } from '../src';

const names: Record<string, string> = { symbol: 'Symbol', side: 'Side', qty: 'Qty', price: 'Price', notional: 'Notional' };
const columnName = (id: string) => names[id];
const run = (ops: Op[], from: Layout = emptyLayout()) => ops.reduce(applyOp, from);
const trade: Op = { op: 'group.create', group: 'trade', label: 'Trade', columns: ['qty', 'price', 'notional'] };

describe('column groups', () => {
  it('makes a group, and a column belongs to one group at most', () => {
    const a = run([trade]);
    expect(a.groups).toEqual({ trade: { label: 'Trade', columns: ['qty', 'price', 'notional'] } });
    const b = applyOp(a, { op: 'group.create', group: 'risk', label: 'Risk', columns: ['notional', 'side'] });
    expect(b.groups?.trade?.columns).toEqual(['qty', 'price']);
    expect(groupOf(b, 'notional')).toBe('risk');
    // Taking every column out of a group removes it, and the key goes with the last group.
    const c = applyOp(b, { op: 'group.setChildren', group: 'risk', columns: ['qty', 'price'] });
    expect(Object.keys(c.groups ?? {})).toEqual(['risk']);
    expect(applyOp(c, { op: 'group.remove', group: 'risk' })).toEqual(emptyLayout());
  });

  it('renames, styles and sets behaviour, returning the same layout when nothing changes', () => {
    const a = run([
      trade,
      { op: 'group.rename', group: 'trade', label: 'Execution' },
      { op: 'group.style', group: 'trade', patch: { bold: true, background: 'var(--primary)' } },
      { op: 'group.setKeepTogether', group: 'trade', keepTogether: true },
      { op: 'group.setShow', group: 'trade', column: 'notional', show: 'open' },
    ]);
    expect(a.groups?.trade).toEqual({
      label: 'Execution',
      columns: ['qty', 'price', 'notional'],
      format: { bold: true, background: 'var(--primary)' },
      keepTogether: true,
      show: { notional: 'open' },
    });
    expect(applyOp(a, { op: 'group.rename', group: 'trade', label: 'Execution' })).toBe(a);
    expect(applyOp(a, { op: 'group.rename', group: 'nope', label: 'X' })).toBe(a);
    const b = run(
      [
        { op: 'group.style', group: 'trade', patch: { bold: null, background: null } },
        { op: 'group.setKeepTogether', group: 'trade', keepTogether: false },
        { op: 'group.setShow', group: 'trade', column: 'notional', show: 'always' },
      ],
      a,
    );
    expect(b.groups?.trade).toEqual({ label: 'Execution', columns: ['qty', 'price', 'notional'] });
  });

  it('shows some column in each state, only for members, and reads the old whenClosed form', () => {
    const show = (column: string, s: 'always' | 'open' | 'closed'): Op => ({ op: 'group.setShow', group: 'trade', column, show: s });
    const a = run([trade, show('price', 'open'), show('notional', 'closed')]);
    expect(a.groups?.trade?.show).toEqual({ price: 'open', notional: 'closed' });
    // Only members, and never a state with nothing showing: here Qty is all that shows while closed.
    expect(applyOp(a, show('side', 'open'))).toBe(a);
    const openOnly = run([trade, show('price', 'open'), show('notional', 'open')]);
    expect(applyOp(openOnly, show('qty', 'open'))).toBe(openOnly);
    // Without Qty, Price still shows while open and Notional while closed.
    const b = applyOp(a, { op: 'group.setChildren', group: 'trade', columns: ['price', 'notional'] });
    expect(b.groups?.trade?.show).toEqual({ price: 'open', notional: 'closed' });
    // Taking Notional out leaves nothing for the closed state, so every column always shows.
    const c = applyOp(b, { op: 'group.setChildren', group: 'trade', columns: ['price'] });
    expect(c.groups?.trade?.show).toBeUndefined();
    const old = { ...emptyLayout(), groups: { trade: { label: 'Trade', columns: ['qty', 'price'], whenClosed: ['price'] } } };
    expect(parseLayout(old).groups?.trade).toEqual({ label: 'Trade', columns: ['qty', 'price'], show: { price: 'open' } });
  });

  it('checks group operations and layouts from outside', () => {
    expect(() => parseOp({ op: 'group.create', group: 'a b', label: 'X', columns: ['qty'] })).toThrow();
    expect(() => parseOp({ op: 'group.create', group: 'a', label: ' ', columns: ['qty'] })).toThrow();
    expect(() => parseOp({ op: 'group.create', group: 'a', label: 'X', columns: [] })).toThrow();
    const layout = run([trade]);
    expect(parseLayout(JSON.parse(JSON.stringify(layout)))).toEqual(layout);
    expect(() => parseLayout({ ...layout, groups: { trade: { label: 'T', columns: ['qty', 'qty'] } } })).toThrow();
  });

  it('explains group changes in words, undoably', () => {
    const c = new LayoutController({ columnName });
    c.apply(trade);
    expect(c.undoLabel).toBe('Group “Trade” made from Qty, Price and Notional');
    c.apply({ op: 'group.setShow', group: 'trade', column: 'notional', show: 'open' });
    expect(c.undoLabel).toBe('Group “Trade”: Notional shows only while the group is open');
    c.apply({ op: 'group.remove', group: 'trade' });
    expect(c.undoLabel).toBe('Group “Trade” ungrouped');
    c.undo();
    expect(c.layout.groups?.trade?.show).toEqual({ notional: 'open' });
    expect(diffLayouts(emptyLayout(), c.layout, { columnName })).toEqual([
      { kind: 'added', subject: 'Group “Trade”', detail: 'Qty, Price, Notional' },
    ]);
  });
});
