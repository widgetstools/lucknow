import { AllEnterpriseModule } from 'ag-grid-enterprise';
import { createGrid, type ColDef, type ColGroupDef, type GridApi } from 'ag-grid-community';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ColumnSync, bindColumns } from '../src/columns';
import { FormatStore } from '../src/format';
import { GROUP_ID_PREFIX, groupDefs } from '../src/groups';
import type { Op } from '@widgetstools/grid-config';

interface Row {
  symbol: string;
  side: string;
  qty: number;
  price: number;
}

const tick = () => new Promise((r) => setTimeout(r, 30));
afterEach(() => {
  document.body.innerHTML = '';
});

const columns: ColDef<Row>[] = [{ field: 'symbol' }, { field: 'side' }, { field: 'qty' }, { field: 'price' }];

/** A grid wired like DataGrid's: groups and column settings reach it only through columnDefs. */
function boot(store = new FormatStore()) {
  const sync = new ColumnSync((id) => store.layout.layout.columns[id], store, () => store.layout.layout.groups);
  const el = document.createElement('div');
  el.style.height = '200px';
  document.body.append(el);
  const api: GridApi<Row> = createGrid(
    el,
    { columnDefs: sync.layoutDefs(columns), rowData: [{ symbol: 'KO', side: 'BUY', qty: 100, price: 70 }] },
    { modules: [AllEnterpriseModule] },
  );
  const unbind = bindColumns(api, store, sync);
  const set = vi.spyOn(api, 'setGridOption');
  const updates = () => set.mock.calls.filter(([key]) => key === 'columnDefs').length;
  const tree = () =>
    api.getColumnDefs()!.map((d) =>
      'children' in d ? `${(d as ColGroupDef).headerName}[${d.children.map((c) => (c as ColDef).colId).join(',')}]` : (d as ColDef).colId,
    );
  return { api, store, updates, tree, done: () => (unbind(), api.destroy()) };
}

const create = (cols = ['qty', 'price']): Op => ({ op: 'group.create', group: 'trade', label: 'Trade', columns: cols });

describe('column groups in the grid', () => {
  it('groups and ungroups without losing widths, sort, pinning, visibility or order', async () => {
    const g = boot();
    g.api.applyColumnState({
      state: [
        { colId: 'price', width: 173, sort: 'desc' },
        { colId: 'qty', width: 91 },
        { colId: 'side', hide: true },
      ],
    });
    g.api.moveColumns(['price'], 2); // symbol, side, price, qty
    await tick();
    const before = g.api.getColumnState();

    g.store.apply(create());
    await tick();
    expect(g.tree()).toEqual(['symbol', 'side', 'Trade[price,qty]']);
    expect(g.api.getColumnState()).toEqual(before);

    g.store.apply({ op: 'group.remove', group: 'trade' });
    await tick();
    expect(g.tree()).toEqual(['symbol', 'side', 'price', 'qty']);
    expect(g.api.getColumnState()).toEqual(before);
    g.done();
  });

  it('brings separate columns together at the first one, and replaces definitions once per change', async () => {
    const g = boot();
    g.store.apply(create(['symbol', 'price']));
    await tick();
    expect(g.tree()).toEqual(['Trade[symbol,price]', 'side', 'qty']);
    expect(g.updates()).toBe(1);
    // Idle and navigating: no more replacements.
    g.api.setFocusedCell(0, 'qty');
    await tick();
    expect(g.updates()).toBe(1);
    g.done();
  });

  it('styles, renames, keeps children together and hides some while closed', async () => {
    const g = boot();
    g.store.apply([
      create(),
      { op: 'group.rename', group: 'trade', label: 'Execution' },
      { op: 'group.style', group: 'trade', patch: { italic: true, background: 'red', align: 'center' } },
      { op: 'group.setKeepTogether', group: 'trade', keepTogether: true },
      { op: 'group.setShow', group: 'trade', column: 'price', show: 'open' },
    ]);
    await tick();
    const def = g.api.getColumnDefs()!.find((d) => 'children' in d) as ColGroupDef<Row>;
    expect(def).toMatchObject({ groupId: `${GROUP_ID_PREFIX}trade`, headerName: 'Execution', marryChildren: true, openByDefault: true });
    expect(def.headerStyle).toMatchObject({ fontStyle: 'italic', backgroundColor: 'red' });
    expect(def.headerClass).toEqual(['wt-dg-h-italic', 'wt-dg-h-center']);
    expect(def.children.map((c) => (c as ColDef).columnGroupShow)).toEqual([undefined, 'open']);
    const cell = document.querySelector<HTMLElement>(`.ag-header-group-cell[col-id^="${GROUP_ID_PREFIX}trade"]`);
    expect(cell?.textContent).toContain('Execution');
    expect(cell?.style.backgroundColor).toBe('red');

    // Closing the group hides Price; the layout change after it keeps the group closed.
    g.api.setColumnGroupOpened(`${GROUP_ID_PREFIX}trade`, false);
    const shown = () => g.api.getAllDisplayedColumns().map((c) => c.getColId());
    expect(shown()).toEqual(['symbol', 'side', 'qty']);
    g.store.apply({ op: 'group.style', group: 'trade', patch: { italic: null } });
    await tick();
    expect(shown()).toEqual(['symbol', 'side', 'qty']);
    const after = document.querySelector<HTMLElement>(`.ag-header-group-cell[col-id^="${GROUP_ID_PREFIX}trade"]`);
    expect(after?.style.fontStyle).toBe('');
    g.done();
  });

  it('leaves the app’s own groups alone and returns the same list when nothing changes', () => {
    const appGroup: ColGroupDef<Row> = { groupId: 'app', headerName: 'App', children: [{ field: 'symbol' }] };
    const list = [appGroup, { field: 'qty' }, { field: 'price' }] as (ColDef<Row> | ColGroupDef<Row>)[];
    expect(groupDefs(list, undefined)).toBe(list);
    const grouped = groupDefs(list, { t: { label: 'T', columns: ['symbol', 'qty'] } });
    expect(grouped[0]).toBe(appGroup);
    expect((grouped[1] as ColGroupDef).children).toEqual([{ field: 'qty' }]);
    expect(groupDefs(grouped, { t: { label: 'T', columns: ['symbol', 'qty'] } })).toBe(grouped);
  });
});
