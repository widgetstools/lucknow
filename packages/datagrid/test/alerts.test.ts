import { AllEnterpriseModule } from 'ag-grid-enterprise';
import { createGrid, type ColDef, type GridApi } from 'ag-grid-community';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ALERT_BUDGET_MS, AlertCenter, AlertWatcher, formatValue, splitMessage } from '../src/alerts';
import { ColumnSync, bindColumns } from '../src/columns';
import { EditingDefs, type EditWarning } from '../src/editing';
import { ExpressionRuntime } from '../src/expressions';
import { FormatStore } from '../src/format';
import type { AlertNotice } from '../src/types';

interface Row {
  id: string;
  symbol: string;
  status: string;
  qty: number;
  price: number;
}
afterEach(() => {
  document.body.innerHTML = '';
});

const columnDefs: ColDef<Row>[] = [
  { field: 'symbol', headerName: 'Symbol' },
  { field: 'status', headerName: 'Status' },
  { field: 'qty', headerName: 'Qty', cellDataType: 'number' },
  { field: 'price', headerName: 'Price', cellDataType: 'number' },
];
const sample = (): Row[] => [
  { id: '1', symbol: 'AAPL', status: 'NEW', qty: 100, price: 100 },
  { id: '2', symbol: 'MSFT', status: 'FILLED', qty: 300, price: 50 },
];

/** A grid wired like DataGrid's, with alerts and editing. */
function boot(rowData = sample(), now = () => Date.now()) {
  const store = new FormatStore();
  const runtime = new ExpressionRuntime<Row>(() => store.layout.layout);
  const warnings: EditWarning[] = [];
  const editing = new EditingDefs<Row>(runtime, (w) => warnings.push(w));
  const sync = new ColumnSync(
    (id) => store.layout.layout.columns[id],
    store,
    () => store.layout.layout.groups,
    runtime,
    editing,
  );
  const el = document.createElement('div');
  el.style.height = '300px';
  document.body.append(el);
  const api: GridApi<Row> = createGrid(el, { columnDefs: sync.layoutDefs(columnDefs), rowData, getRowId: (p) => p.data.id, defaultColDef: { editable: true } }, { modules: [AllEnterpriseModule] });
  const unbind = bindColumns(api, store, sync);
  const detach = runtime.attach(api, el, store.subscribe);
  const center = new AlertCenter();
  const notices: AlertNotice[] = [];
  center.subscribe((n) => n && notices.push(n));
  const watcher = new AlertWatcher<Row>(runtime, api, center, now);
  const update = (patch: Partial<Row> & { id: string }) => {
    const row = { ...api.getRowNode(patch.id)!.data!, ...patch };
    api.applyTransaction({ update: [row] });
  };
  return { api, store, runtime, editing, warnings, center, notices, watcher, update, done: () => (watcher.destroy(), detach(), unbind(), api.destroy()) };
}

describe('editing', () => {
  it('lets the rows a condition picks be edited, only while the grid’s editing is on', () => {
    const g = boot();
    const editable = (id: string, col: string) => g.api.getColumn(col)!.isCellEditable(g.api.getRowNode(id)!);
    expect(editable('2', 'price')).toBe(true);
    g.store.apply({ op: 'editing.setEditable', columns: ['price'], editable: '[Status] = "NEW"' });
    expect(editable('1', 'price')).toBe(true);
    expect(editable('2', 'price')).toBe(false);
    g.store.apply({ op: 'editing.setEditable', columns: ['qty'], editable: false });
    expect(editable('1', 'qty')).toBe(false);
    g.api.setGridOption('defaultColDef', { editable: false });
    expect(editable('1', 'price')).toBe(false);
    g.done();
  });

  it('sets the editor and its limits, and checks a new value before it goes in', () => {
    const g = boot();
    g.store.apply({ op: 'editing.setEditor', columns: ['price'], editor: { type: 'number', min: 0, step: 0.01 } });
    g.store.apply({ op: 'editing.addCheck', column: 'price', check: { id: 'big', when: '[Price] * [Qty] > 50000', action: 'block', message: 'Over the 50,000 notional limit' } });
    g.store.apply({ op: 'editing.addCheck', column: 'price', check: { id: 'jump', when: 'ABS([Price] - PREV([Price])) > 0 OR [Price] > 200', action: 'warn', message: 'Far from the last price' } });
    const def = g.api.getColumn('price')!.getColDef();
    expect(def.cellEditor).toBe('agNumberCellEditor');
    const params = def.cellEditorParams as { min: number; step: number; getValidationErrors: (p: unknown) => string[] | null };
    expect([params.min, params.step]).toEqual([0, 0.01]);

    const node = g.api.getRowNode('1')!;
    const validate = (value: number) => params.getValidationErrors({ value, internalErrors: null, cellEditorParams: { data: node.data, colDef: def } });
    expect(validate(600)).toEqual(['Over the 50,000 notional limit']);
    expect(validate(120)).toBeNull();
    expect(validate(300)).toBeNull();
    // The warning shows once the value is in.
    g.editing.committed('price', node.data);
    expect(g.warnings).toEqual([{ colId: 'price', row: node.data, messages: ['Far from the last price'] }]);
    g.done();
  });
});

describe('alerts', () => {
  it('fires a row alert when its condition turns true, with the message filled in, then stays quiet', async () => {
    let now = 1_000_000;
    const g = boot(sample(), () => now);
    g.store.apply({
      op: 'alert.add',
      alert: {
        id: 'jump',
        name: 'Price jump',
        scope: 'row',
        when: 'ABS(PCT_CHANGE([Price])) >= 2%',
        severity: 'warning',
        message: '{Symbol} moved {PCT_CHANGE([Price]):+0.0%} to {Price}',
        flash: true,
      },
    });
    g.update({ id: '1', price: 101 });
    expect(g.notices).toEqual([]);
    g.update({ id: '1', price: 104 });
    expect(g.notices.map((n) => [n.name, n.message, n.rowId, n.severity])).toEqual([['Price jump', 'AAPL moved +3.0% to 104', '1', 'warning']]);
    // False, then true again inside the quiet period: nothing; after it, it fires again.
    g.update({ id: '1', price: 104.5 });
    g.update({ id: '1', price: 110 });
    expect(g.notices).toHaveLength(1);
    now += 30_001;
    g.update({ id: '1', price: 111 });
    g.update({ id: '1', price: 120 });
    expect(g.notices).toHaveLength(2);
    g.done();
  });

  it('hears async transactions, as streaming prices send them', async () => {
    const g = boot();
    g.store.apply({ op: 'alert.add', alert: { id: 'jump', name: 'Jump', scope: 'row', when: 'ABS(PCT_CHANGE([Price])) >= 2%', severity: 'info', message: '{Symbol}' } });
    g.api.applyTransactionAsync({ update: [{ ...g.api.getRowNode('1')!.data!, price: 110 }] });
    g.api.flushAsyncTransactions();
    // The grid reports a flushed batch a moment later.
    await new Promise((r) => setTimeout(r, 0));
    expect(g.notices.map((n) => n.message)).toEqual(['AAPL']);
    g.done();
  });

  it('fires a book alert when an aggregate crosses, not for what was already true at load', () => {
    const g = boot();
    g.store.apply({ op: 'alert.add', alert: { id: 'gross', name: 'Gross limit', scope: 'book', when: 'SUM([Qty]) > 500', severity: 'critical', message: 'Book quantity {SUM([Qty])} is over 500' } });
    g.update({ id: '2', qty: 450 });
    expect(g.notices.map((n) => n.message)).toEqual(['Book quantity 550 is over 500']);
    expect(g.notices[0]!.rowId).toBeUndefined();
    // New row data where it already holds: nothing new.
    g.api.setGridOption('rowData', [...sample(), { id: '3', symbol: 'IBM', status: 'NEW', qty: 900, price: 1 }]);
    expect(g.notices).toHaveLength(1);
    // A book alert can't read a row.
    g.store.apply({ op: 'alert.update', id: 'gross', patch: { when: '[Qty] > 1' } });
    expect(g.runtime.status('alert', 'gross')).toMatchObject({ ok: false });
    g.done();
  });

  it('skips snoozed and switched-off alerts, and tests one on demand', () => {
    const g = boot();
    g.store.apply({ op: 'alert.add', alert: { id: 'big', name: 'Big', scope: 'row', when: '[Qty] > 1000', severity: 'info', message: '{Symbol} {Qty:0}' } });
    g.center.snooze('big', 60_000);
    g.update({ id: '1', qty: 2000 });
    expect(g.notices).toEqual([]);
    expect(g.watcher.test('big')).toBe(true);
    expect(g.notices.map((n) => [n.name, n.message, n.rowId])).toEqual([['Big (test)', 'AAPL 2,000', '1']]);
    g.store.apply({ op: 'alert.toggle', id: 'big', on: false });
    g.update({ id: '2', qty: 5000 });
    expect(g.notices).toHaveLength(1);
    g.done();
  });

  it('checks 20 row alerts on a 500-row batch of a 50,000-row book within the frame budget', () => {
    const book: Row[] = Array.from({ length: 50_000 }, (_, i) => ({ id: String(i), symbol: `S${i % 400}`, status: i % 3 ? 'NEW' : 'FILLED', qty: 100 + (i % 50), price: 50 + (i % 97) }));
    const g = boot(book);
    for (let i = 0; i < 20; i++) {
      g.store.apply({
        op: 'alert.add',
        alert: { id: `a${i}`, name: `A${i}`, scope: 'row', when: `ABS(PCT_CHANGE([Price])) >= ${5 + i}% AND [Qty] > ${100 + i}`, severity: 'info', message: '{Symbol}' },
      });
    }
    g.runtime.alerts();
    const batch = book.slice(0, 500).map((r) => ({ ...r, price: r.price * 1.5 }));
    const start = performance.now();
    g.api.applyTransaction({ update: batch });
    const took = performance.now() - start;
    // The watcher stops at its budget and leaves the rest for the next frame.
    expect(g.watcher.pending).toBeLessThan(500);
    const first = 500 - g.watcher.pending;
    // Warm: how long the rest take, all at once.
    const t = performance.now();
    let frames = 0;
    while (g.watcher.pending) (g.watcher.drain(), frames++);
    const rest = performance.now() - t;
    console.log(
      `500-row batch, 20 row alerts: ${took.toFixed(1)} ms with the grid's own work; ${first} rows in the first ${ALERT_BUDGET_MS} ms; the other ${500 - first} in ${frames} frames, ${rest.toFixed(1)} ms`,
    );
    g.done();
  });
});

describe('messages', () => {
  it('splits a template into text, columns and formatted expressions', () => {
    const parts = splitMessage('{symbol} moved {PCT_CHANGE([Price]):+0.0%} at {Price:0.00}', [
      { id: 'symbol', name: 'Symbol' },
      { id: 'price', name: 'Price' },
    ]);
    expect(parts).toEqual([{ src: '[Symbol]' }, { text: ' moved ' }, { src: 'PCT_CHANGE([Price])', format: '+0.0%' }, { text: ' at ' }, { src: '[Price]', format: '0.00' }]);
    // A column's id works too, once a label renames it.
    expect(splitMessage('{price}', [{ id: 'price', name: 'Px' }])).toEqual([{ src: '[Px]' }]);
    expect([formatValue(0.0312, '+0.0%'), formatValue(-0.5, '+0%'), formatValue(3, '0.00'), formatValue(1234.567)]).toEqual(['+3.1%', '-50%', '3.00', '1,234.57']);
  });
});

describe('toast delivery', () => {
  afterEach(() => vi.useRealTimers());

  const center = (limit = 3) => {
    vi.useFakeTimers();
    const c = new AlertCenter(() => limit);
    const toasts: AlertNotice[] = [];
    c.onToast((n) => toasts.push(n));
    const fire = (name: string, k = 1, severity: AlertNotice['severity'] = 'info') => {
      for (let i = 0; i < k; i++) c.emit({ alertId: name, name, severity, message: `${name} ${i}` });
    };
    return { c, toasts, fire };
  };

  it('lets the limit through, then sums the rest up in one toast when a slot frees', () => {
    const { c, toasts, fire } = center(3);
    fire('Price jump', 8);
    fire('Big fill', 4, 'warning');
    expect(toasts.map((t) => t.message)).toEqual(['Price jump 0', 'Price jump 1', 'Price jump 2']);
    expect(c.log).toHaveLength(12);
    expect(c.unread).toBe(12);

    vi.advanceTimersByTime(10_000);
    expect(toasts).toHaveLength(4);
    expect(toasts[3]).toMatchObject({ name: 'Held back', severity: 'warning', count: 9, message: '9 alerts: Price jump 5, Big fill 4' });

    // While they keep coming, they keep being summed up: one toast every 10 seconds.
    fire('Reject', 3);
    expect(toasts).toHaveLength(4);
    vi.advanceTimersByTime(10_000);
    expect(toasts.at(-1)).toMatchObject({ count: 3, message: '3 alerts: Reject 3' });
    // A quiet 10 seconds ends that: the next one is a toast of its own.
    vi.advanceTimersByTime(10_000);
    fire('Reject');
    expect(toasts.at(-1)).toMatchObject({ message: 'Reject 0' });
    expect(toasts.at(-1)?.count).toBeUndefined();
    c.markRead();
    expect(c.unread).toBe(0);
  });

  it('holds every toast while paused, and sums them up on resuming', () => {
    const { c, toasts, fire } = center(5);
    c.pause(true);
    fire('Price jump', 2);
    fire('Reject', 1, 'critical');
    vi.advanceTimersByTime(60_000);
    expect(toasts).toHaveLength(0);
    expect(c.unread).toBe(3);
    c.pause(false);
    expect(toasts).toEqual([expect.objectContaining({ severity: 'critical', count: 3, message: '3 alerts: Price jump 2, Reject 1' })]);
  });
});
