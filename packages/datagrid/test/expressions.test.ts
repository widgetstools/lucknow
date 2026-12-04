import { AllEnterpriseModule } from 'ag-grid-enterprise';
import { createGrid, type ColDef, type GridApi } from 'ag-grid-community';
import { afterEach, describe, expect, it } from 'vitest';

import { ColumnSync, bindColumns } from '../src/columns';
import { ExpressionRuntime } from '../src/expressions';
import { FormatStore } from '../src/format';

interface Row {
  id: string;
  symbol: string;
  side: string;
  qty: number;
  price: number;
}
const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
afterEach(() => {
  document.body.innerHTML = '';
});

const columnDefs: ColDef<Row>[] = [
  { field: 'symbol', headerName: 'Symbol' },
  { field: 'side', headerName: 'Side' },
  { field: 'qty', headerName: 'Qty', cellDataType: 'number' },
  { field: 'price', headerName: 'Price', cellDataType: 'number' },
];
const rows: Row[] = [
  { id: '1', symbol: 'AAPL', side: 'BUY', qty: 100, price: 10 },
  { id: '2', symbol: 'AAPL', side: 'SELL', qty: 300, price: 10 },
  { id: '3', symbol: 'MSFT', side: 'SELL', qty: 200, price: 20 },
];

/** A grid wired like DataGrid's. */
function boot() {
  const store = new FormatStore();
  const runtime = new ExpressionRuntime<Row>(() => store.layout.layout);
  const sync = new ColumnSync((id) => store.layout.layout.columns[id], store, () => store.layout.layout.groups, runtime);
  const el = document.createElement('div');
  el.style.height = '300px';
  document.body.append(el);
  const api: GridApi<Row> = createGrid(el, { columnDefs: sync.layoutDefs(columnDefs), rowData: rows.map((r) => ({ ...r })), getRowId: (p) => p.data.id }, { modules: [AllEnterpriseModule] });
  const unbind = bindColumns(api, store, sync);
  const detach = runtime.attach(api, el, store.subscribe);
  const value = (id: string, col: string) => api.getCellValue({ rowNode: api.getRowNode(id)!, colKey: col });
  const cell = (id: string, col: string) => el.querySelector(`.ag-row[row-id="${id}"] .ag-cell[col-id="${col}"]`)!;
  const row = (id: string) => el.querySelector(`.ag-row[row-id="${id}"]`)!;
  return { api, store, runtime, el, value, cell, row, done: () => (detach(), unbind(), api.destroy()) };
}

describe('calculated columns and rules in the grid', () => {
  it('adds a calculated column after its column, reading book aggregates, and updates it by delta', async () => {
    const g = boot();
    g.store.apply({ op: 'calc.add', id: 'share', name: 'Share', expression: '[Qty] * [Price] / SUM([Qty]) ', after: 'qty' });
    expect(g.api.getColumns()!.map((c) => c.getColId())).toEqual(['symbol', 'side', 'qty', 'share', 'price']);
    expect(g.api.getColumn('share')!.getColDef().cellDataType).toBe('number');
    expect(g.value('1', 'share')).toBeCloseTo(1000 / 600);

    // Another calculated column can read it, and SUMIF splits by the row's own symbol.
    g.store.apply({ op: 'calc.add', id: 'sym', name: 'Symbol qty', expression: 'SUMIF([Symbol], [@Symbol], [Qty]) + [Share] * 0' });
    expect(g.value('1', 'sym')).toBe(400);
    g.api.applyTransaction({ update: [{ ...rows[1]!, qty: 500 }] });
    expect(g.value('1', 'sym')).toBe(600);
    expect(g.value('3', 'share')).toBeCloseTo(4000 / 800);

    // Errors show as their code; renaming keeps the column, removing takes it out.
    g.store.apply({ op: 'calc.update', id: 'share', expression: '[Qty] / 0' });
    expect(g.value('1', 'share')).toBe('#DIV/0!');
    g.store.apply({ op: 'calc.remove', id: 'share' });
    expect(g.api.getColumn('share')).toBeNull();
    expect(g.runtime.status('calc', 'sym')).toMatchObject({ ok: false });
    g.done();
  });

  it('reports a cycle between calculated columns as an error', () => {
    const g = boot();
    g.store.apply([
      { op: 'calc.add', id: 'a', name: 'A', expression: '[B] + 1' },
      { op: 'calc.add', id: 'b', name: 'B', expression: '[A] + 1' },
    ]);
    expect(g.runtime.status('calc', 'a')).toMatchObject({ ok: false, issues: [{ message: 'A and B use each other' }] });
    g.done();
  });

  it('styles matching cells, rows and headers, first rule first, and follows the data', async () => {
    const g = boot();
    g.store.apply([
      { op: 'rule.add', rule: { id: 'sell', name: 'Sells', target: 'row', when: '[Side] = "SELL"', style: { background: 'red' } } },
      { op: 'rule.add', rule: { id: 'big', name: 'Big', target: 'cells', columns: ['qty'], when: '[Qty] > AVERAGE([Qty])', style: { bold: true } } },
      { op: 'rule.add', rule: { id: 'heavy', name: 'Heavy', target: 'header', columns: ['qty'], when: 'SUM([Qty]) > 1000', style: { color: 'blue' } } },
    ]);
    await frame();
    expect(g.row('2').classList.contains('wt-rule-sell')).toBe(true);
    expect(g.row('1').classList.contains('wt-rule-sell')).toBe(false);
    expect(g.cell('2', 'qty').classList.contains('wt-rule-big')).toBe(true);
    expect(g.cell('3', 'qty').classList.contains('wt-rule-big')).toBe(false);
    expect(g.runtime.matches('sell')).toBe(2);
    const sheet = () => document.head.querySelector(`style[data-wt-rules="${g.runtime.scope}"]`)!.textContent!;
    expect(sheet()).toContain('.ag-row.wt-rule-sell .ag-cell { background-color: red !important; }');
    expect(sheet()).not.toContain('col-id="qty"');

    // A new order moves the average and the book total: cells and the header follow.
    g.api.applyTransaction({ add: [{ id: '4', symbol: 'TSLA', side: 'BUY', qty: 900, price: 1 }] });
    await frame();
    expect(g.cell('2', 'qty').classList.contains('wt-rule-big')).toBe(false);
    expect(g.cell('4', 'qty').classList.contains('wt-rule-big')).toBe(true);
    expect(sheet()).toContain('.ag-header-cell[col-id="qty"] { color: blue !important; }');

    // Switched off, a rule's class and style go.
    g.store.apply({ op: 'rule.toggle', id: 'sell', on: false });
    await frame();
    expect(g.row('2').classList.contains('wt-rule-sell')).toBe(false);
    expect(sheet()).not.toContain('wt-rule-sell');
    g.done();
    expect(document.head.querySelector(`style[data-wt-rules]`)).toBeNull();
  });

  it('refuses a header rule that reads a row', () => {
    const g = boot();
    g.store.apply({ op: 'rule.add', rule: { id: 'h', name: 'H', target: 'header', columns: ['qty'], when: '[Qty] > 1', style: { bold: true } } });
    expect(g.runtime.status('rule', 'h')).toMatchObject({ ok: false, issues: [{ message: expect.stringContaining('can’t read a row') }] });
    g.done();
  });
});
