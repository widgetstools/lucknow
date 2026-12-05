import { describe, expect, it } from 'vitest';

import {
  LayoutController,
  diffLayouts,
  emptyLayout,
  freeName,
  layoutFileName,
  makeLayoutFile,
  parseLayout,
  parseLayoutFile,
  parseSeed,
  pickLayoutState,
  seedLayout,
  type Layout,
} from '../src';

const seed = {
  $schema: './grid-studio.schema.json',
  seedVersion: 4,
  grids: {
    'orders-blotter': {
      columns: [
        { colId: 'orderId', field: 'orderId', headerName: 'Order', type: 'text' },
        { colId: 'price', field: 'price', type: 'number', width: 110 },
      ],
      gridOptions: { rowHeight: 28 },
      defaultLayout: 'desk-default',
      layouts: [
        {
          id: 'desk-default',
          name: 'Desk default',
          columns: { price: { format: { bold: true, decimals: 2 } } },
          state: { columnPinning: { leftColIds: ['orderId'], rightColIds: [] } },
        },
      ],
    },
  },
};

describe('seed', () => {
  it('reads grids, columns and global layouts', () => {
    const parsed = parseSeed(seed);
    const grid = parsed.grids['orders-blotter']!;
    expect(grid.columns?.[1]).toEqual({ colId: 'price', field: 'price', type: 'number', width: 110 });
    const layout = seedLayout(grid.layouts![0]!);
    expect(parseLayout(layout)).toEqual(layout);
    expect(layout.columns.price?.format).toEqual({ bold: true, decimals: 2 });
  });

  it('holds global layouts to the layout rules', () => {
    const bad = JSON.parse(JSON.stringify(seed)) as typeof seed;
    bad.grids['orders-blotter'].layouts[0]!.columns.price.format = { color: 'url(x)' } as never;
    expect(() => parseSeed(bad)).toThrow();
    expect(() => parseSeed({ ...seed, seedVersion: 0 })).toThrow();
  });
});

describe('grid state in layouts', () => {
  it('keeps only the layout keys of AG Grid state', () => {
    const picked = pickLayoutState({ sort: { sortModel: [] }, scroll: { top: 10 }, focusedCell: {}, columnOrder: { orderedColIds: ['a'] } });
    expect(Object.keys(picked)).toEqual(['columnOrder', 'sort']);
    expect(() => parseLayout({ schemaVersion: 1, columns: {}, state: { scroll: { top: 1 } } })).toThrow();
  });
});

describe('layout files', () => {
  it('round-trips through JSON and is checked on the way in', () => {
    const layout: Layout = { ...emptyLayout(), columns: { qty: { format: { italic: true } } } };
    const file = makeLayoutFile('orders-blotter', [{ name: 'Risk check', layout }], new Date('2026-12-03T10:00:00Z'));
    expect(parseLayoutFile(JSON.parse(JSON.stringify(file)))).toEqual(file);
    expect(() => parseLayoutFile({ ...file, layouts: [] })).toThrow();
    expect(() => parseLayoutFile({ ...file, kind: 'something' })).toThrow();
  });

  it('names files and finds free names', () => {
    expect(layoutFileName('Risk check')).toBe('risk-check.gridlayout.json');
    expect(freeName('Risk check', ['Risk check', 'Risk check (2)'])).toBe('Risk check (3)');
    expect(freeName('New', ['Old'])).toBe('New');
  });
});

describe('diffLayouts', () => {
  it('lists added, changed and removed formats and state in plain words', () => {
    const a: Layout = {
      schemaVersion: 1,
      columns: { price: { format: { align: 'left', bold: true } }, venue: { format: { italic: true } } },
      state: { sort: { sortModel: [] } },
    };
    const b: Layout = {
      schemaVersion: 1,
      columns: { price: { format: { align: 'right', bold: true, header: { underline: true } } }, qty: { format: { decimals: 2 } } },
      state: { sort: { sortModel: [{ colId: 'price', sort: 'desc' }] }, columnSizing: { columnSizingModel: [] } },
    };
    const names: Record<string, string> = { price: 'Price', qty: 'Qty', venue: 'Venue' };
    expect(diffLayouts(a, b, { columnName: (id) => names[id] })).toEqual([
      { kind: 'changed', subject: 'Price cells', detail: 'aligned left → aligned right' },
      { kind: 'changed', subject: 'Price header', detail: 'underlined' },
      { kind: 'added', subject: 'Qty format', detail: '2 decimals' },
      { kind: 'removed', subject: 'Venue format', detail: '' },
      { kind: 'added', subject: 'Column widths', detail: '' },
      { kind: 'changed', subject: 'Sort', detail: '' },
    ]);
    expect(diffLayouts(a, a)).toEqual([]);
  });
});

describe('LayoutController with saved layouts', () => {
  const v1: Layout = { schemaVersion: 1, columns: { price: { format: { bold: true } } } };

  it('opens a layout with its unsaved draft', () => {
    const c = new LayoutController();
    c.load(v1, { ...v1, columns: { price: { format: { italic: true } } } });
    expect(c.dirty).toBe(true);
    expect(c.layout.columns.price?.format).toEqual({ italic: true });
    expect(c.canUndo).toBe(false);
  });

  it('restores a version as one undo step', () => {
    const c = new LayoutController({ saved: v1 });
    const change = c.replace(emptyLayout(), 'Restore v1');
    expect(change?.reason).toBe('replace');
    expect(c.layout.columns).toEqual({});
    expect(c.replace(emptyLayout(), 'again')).toBeUndefined();
    c.undo();
    expect(c.layout.columns.price).toBeDefined();
  });

  it('changes a preview in place, and taking it back leaves nothing to undo', () => {
    const c = new LayoutController({ saved: v1 });
    const bold = (on: boolean): Layout => ({ ...v1, columns: { price: { format: { bold: true, italic: on } }, qty: { format: { bold: on } } } });
    c.replace(bold(true), 'Assistant: x', true);
    c.replace(bold(false), 'Assistant: x', true);
    expect(c.undoLabel).toBe('Assistant: x');
    c.undo();
    expect(c.canUndo).toBe(false);
    c.redo();
    c.replace(v1, 'Assistant: x', true);
    expect(c.canUndo).toBe(false);
    expect(c.dirty).toBe(false);
  });

  it('saves with grid state, and undo keeps that state', () => {
    const c = new LayoutController({ saved: v1 });
    c.apply({ op: 'format.update', columns: ['qty'], patch: { italic: true } });
    const state = { columnSizing: { columnSizingModel: [{ colId: 'qty', width: 90 }] } };
    const change = c.markSaved({ ...c.layout, state });
    expect(change.reason).toBe('save');
    expect(c.dirty).toBe(false);
    c.undo();
    expect(c.layout.columns.qty).toBeUndefined();
    expect(c.layout.state).toBe(state);
  });
});
