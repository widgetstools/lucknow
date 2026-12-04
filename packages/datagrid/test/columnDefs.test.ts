import { AllEnterpriseModule } from 'ag-grid-enterprise';
import { createGrid, type ColDef, type GridApi, type GridOptions } from 'ag-grid-community';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ColumnSync, MAX_COLUMN_UPDATES_PER_SECOND, bindColumns } from '../src/columns';
import { FormatStore } from '../src/format';
import type { Op } from '@widgetstools/grid-config';

interface Row {
  name: string;
  pnl: number;
}

const tick = () => new Promise((r) => setTimeout(r, 30));

afterEach(() => {
  document.body.innerHTML = '';
});

/**
 * A grid built the way DataGrid builds one: layout settings go in with the column definitions, and
 * later changes reach the grid only through setGridOption('columnDefs'). Counts those replacements.
 */
function boot(columns: ColDef<Row>[], store = new FormatStore()) {
  const sync = new ColumnSync((id) => store.layout.layout.columns[id], store);
  const el = document.createElement('div');
  el.style.height = '200px';
  document.body.append(el);
  const options: GridOptions<Row> = {
    columnDefs: sync.defs(columns),
    rowData: [
      { name: 'a', pnl: -5 },
      { name: 'b', pnl: 12 },
    ],
  };
  const api: GridApi<Row> = createGrid(el, options, { modules: [AllEnterpriseModule] });
  const unbind = bindColumns(api, store, sync);
  const set = vi.spyOn(api, 'setGridOption');
  const updates = () => set.mock.calls.filter(([key]) => key === 'columnDefs').length;
  const def = (id: string) => api.getColumnDef(id)!;
  const done = () => {
    unbind();
    api.destroy();
  };
  return { api, store, sync, updates, def, done };
}

const own: ColDef<Row>[] = [
  { field: 'name', headerName: 'Name', cellClass: 'app-cell' },
  { field: 'pnl', headerName: 'P&L', cellStyle: { padding: '1px' }, cellClassRules: { 'app-big': (p) => Math.abs(p.value) > 10 } },
];

describe('column definitions from the layout', () => {
  it('starts with the layout in the definitions: no replacement at boot, and none while idle', async () => {
    const store = new FormatStore();
    store.apply([
      { op: 'format.update', columns: ['pnl'], patch: { bold: true, decimals: 1 } },
      { op: 'header.update', columns: ['pnl'], patch: { label: 'Profit' } },
    ]);
    const g = boot(own, store);
    await tick();
    expect(g.updates()).toBe(0);
    expect(g.def('pnl').headerName).toBe('Profit');
    expect((g.def('pnl').cellStyle as Record<string, string>).fontWeight).toBe('700');
    // Navigation is no reason to touch column definitions.
    for (let i = 0; i < 10; i++) g.api.setFocusedCell(i % 2, i % 2 ? 'pnl' : 'name');
    await tick();
    expect(g.updates()).toBe(0);
    g.done();
  });

  // Every kind of change the inspector and toolbars make: each replaces the definitions at most once,
  // and asking for the same thing again replaces nothing.
  const changes: [string, Op][] = [
    ['text style', { op: 'format.update', columns: ['pnl'], patch: { italic: true, color: '#123456' } }],
    ['fill and alignment', { op: 'format.update', columns: ['pnl'], patch: { background: '#eee', align: 'center' } }],
    ['borders', { op: 'format.update', columns: ['pnl'], patch: { border: 'all', borderStyle: 'dashed' } }],
    ['sign colors', { op: 'format.update', columns: ['pnl'], patch: { signColors: true } }],
    ['number format', { op: 'format.update', columns: ['pnl'], patch: { decimals: 2, scale: 'K' } }],
    ['header style', { op: 'format.updateHeader', columns: ['pnl'], patch: { bold: true, align: 'right' } }],
    ['header label and tooltip', { op: 'header.update', columns: ['pnl'], patch: { label: 'Profit', tooltip: 'Today' } }],
    ['header icon and parts', { op: 'header.update', columns: ['pnl'], patch: { icon: { name: 'dollar', position: 'before' }, parts: ['label', 'sort'] } }],
    ['cell parts', { op: 'cells.setParts', columns: ['pnl'], parts: ['change', 'value', 'bar'] }],
  ];
  for (const [name, op] of changes) {
    it(`${name}: one replacement, then none for the same change`, async () => {
      const g = boot(own);
      g.store.apply(op);
      await tick();
      expect(g.updates()).toBe(1);
      g.store.apply(op);
      await tick();
      expect(g.updates()).toBe(1);
      // The copies getColumnDefs() hands back count as unchanged.
      const defs = g.api.getColumnDefs()!;
      expect(g.sync.defs(defs)).toBe(defs);
      g.done();
    });
  }

  it('keeps the column’s own settings, and puts everything back on undo', async () => {
    const g = boot(own);
    g.store.apply([
      { op: 'format.update', columns: ['pnl'], patch: { bold: true, border: 'left' } },
      { op: 'header.update', columns: ['pnl'], patch: { label: 'Profit' } },
    ]);
    await tick();
    const style = g.def('pnl').cellStyle as Record<string, string>;
    expect(style).toMatchObject({ padding: '1px', fontWeight: '700' });
    expect(Object.keys(g.def('pnl').cellClassRules!)).toEqual(['app-big', 'wt-dg-bordered', 'wt-xf-pnl']);

    g.store.layout.undo();
    await tick();
    expect(g.def('pnl').headerName).toBe('P&L');
    // Blanks clear what the layout set; the column's own style stays.
    expect(g.def('pnl').cellStyle).toMatchObject({ padding: '1px', fontWeight: '' });
    expect(g.def('name').cellClass).toBe('app-cell');
    g.done();
  });

  it('gives column definitions the app sets later the layout’s settings, once', async () => {
    const g = boot(own);
    g.store.apply({ op: 'header.update', columns: ['pnl'], patch: { label: 'Profit' } });
    await tick();
    const before = g.updates();
    g.api.setGridOption('columnDefs', [{ field: 'name' }, { field: 'pnl', headerName: 'PnL' }]);
    await tick();
    // The app's own update, then ours: no more.
    expect(g.updates() - before).toBe(2);
    expect(g.def('pnl').headerName).toBe('Profit');
    expect(g.sync.ownName('pnl')).toBe('PnL');
    g.done();
  });

  it('applies fast bursts of edits, as from the drawer, every one', async () => {
    const g = boot(own);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    // A stepper clicked quickly, a color dragged, then a run of undos.
    for (let i = 0; i < 30; i++) g.store.apply({ op: 'format.update', columns: ['pnl'], patch: { fontSize: 10 + (i % 8) } });
    for (let i = 0; i < 20; i++) g.store.layout.undo();
    g.store.apply({ op: 'header.update', columns: ['pnl'], patch: { label: 'Last' } });
    await tick();
    expect(g.def('pnl').headerName).toBe('Last');
    expect((g.def('pnl').cellStyle as Record<string, string>).fontSize).toBe(`${10 + (9 % 8)}px`);
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
    g.done();
  });

  it(`stops a loop through newColumnsLoaded, with an error, after ${MAX_COLUMN_UPDATES_PER_SECOND} rounds`, async () => {
    // A layout that never settles: a new label every time it is read.
    let n = 0;
    const store = new FormatStore();
    const sync = new ColumnSync((id) => ({ ...store.layout.layout.columns[id], header: { label: `L${n++}` } }), store);
    const el = document.createElement('div');
    document.body.append(el);
    const api = createGrid<Row>(el, { columnDefs: [{ field: 'name' }] }, { modules: [AllEnterpriseModule] });
    const unbind = bindColumns(api, store, sync);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const set = vi.spyOn(api, 'setGridOption');
    // The app loads new columns; each round of ours makes the grid load new columns again.
    api.setGridOption('columnDefs', [{ field: 'name' }]);
    await new Promise((r) => setTimeout(r, 300));
    const ours = set.mock.calls.filter(([key]) => key === 'columnDefs').length - 1;
    expect(ours).toBe(MAX_COLUMN_UPDATES_PER_SECOND);
    expect(error).toHaveBeenCalledOnce();
    // Layout changes still go through.
    store.apply({ op: 'format.update', columns: ['name'], patch: { bold: true } });
    expect((api.getColumnDef('name')!.cellStyle as Record<string, string>).fontWeight).toBe('700');
    error.mockRestore();
    unbind();
    api.destroy();
  });
});
