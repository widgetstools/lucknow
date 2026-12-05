import { AllEnterpriseModule } from 'ag-grid-enterprise';
import { createGrid, type ColDef, type GridApi } from 'ag-grid-community';
import { afterEach, expect, it, vi } from 'vitest';

import { connectBridge, type LiveDraft } from '../src/bridge';
import { bindColumns, ColumnSync } from '../src/columns';
import { EditingDefs } from '../src/editing';
import { ExpressionRuntime } from '../src/expressions';
import { FormatStore } from '../src/format';

interface Row {
  id: string;
  symbol: string;
  side: string;
  notional: number;
}
const columnDefs: ColDef<Row>[] = [{ field: 'symbol' }, { field: 'side' }, { field: 'notional', cellDataType: 'number' }];
const rows: Row[] = [
  { id: '1', symbol: 'AAPL', side: 'SELL', notional: 2_000_000 },
  { id: '2', symbol: 'MSFT', side: 'BUY', notional: 500_000 },
  { id: '3', symbol: 'NVDA', side: 'SELL', notional: 100 },
];

/** A socket the test plays the server's side of. */
function fakeSocket() {
  const sent: any[] = [];
  const s = {
    readyState: 0,
    sent,
    send: (data: string) => sent.push(JSON.parse(data)),
    close: () => s.onclose?.(),
    onopen: null as null | (() => void),
    onclose: null as null | (() => void),
    onerror: null as null | (() => void),
    onmessage: null as null | ((e: { data: unknown }) => void),
    open() {
      s.readyState = 1;
      s.onopen?.();
    },
    request(msg: object) {
      s.onmessage?.({ data: JSON.stringify(msg) });
      return sent.at(-1).result;
    },
  };
  return s;
}

let done: (() => void)[] = [];
afterEach(() => {
  done.forEach((f) => f());
  done = [];
  vi.useRealTimers();
});

function boot() {
  const store = new FormatStore();
  const runtime = new ExpressionRuntime<Row>(() => store.layout.layout);
  const sync = new ColumnSync(
    (id) => store.layout.layout.columns[id],
    store,
    () => store.layout.layout.groups,
    runtime,
    new EditingDefs<Row>(runtime, () => {}),
  );
  const el = document.createElement('div');
  el.style.height = '300px';
  document.body.append(el);
  const api: GridApi<Row> = createGrid(el, { columnDefs: sync.layoutDefs(columnDefs), rowData: rows, getRowId: (p) => p.data.id }, { modules: [AllEnterpriseModule] });
  const unbind = bindColumns(api, store, sync);
  const detach = runtime.attach(api, el, store.subscribe);
  const socket = fakeSocket();
  const drafts: (LiveDraft | null)[] = [];
  const stop = connectBridge(
    { gridId: 'orders', title: 'Orders', api: () => api, layout: store.layout, subscribe: store.subscribe, expressions: runtime, layoutName: () => 'Desk', onDraft: (d) => drafts.push(d) },
    { url: 'ws://test', socket: () => socket },
  );
  done.push(() => (stop(), detach(), unbind(), api.destroy()));
  return { api, store, socket, drafts };
}

it('says hello, answers checks and context, and shows operations as a draft to apply or reject', () => {
  const { store, socket, drafts } = boot();
  socket.open();
  expect(socket.sent[0]).toMatchObject({
    type: 'hello',
    gridId: 'orders',
    title: 'Orders',
    rowCount: 3,
    layoutName: 'Desk',
    columns: [
      { id: 'symbol', name: 'Symbol' },
      { id: 'side', name: 'Side' },
      { id: 'notional', name: 'Notional', type: 'number' },
    ],
  });

  expect(socket.request({ id: 1, type: 'check', expression: '[Notional] >= 1000000 AND [Side] = "SELL"' })).toEqual({ ok: true, type: 'boolean', matches: 1, rows: 3 });
  expect(socket.request({ id: 2, type: 'check', expression: '[Notionl] > 1' })).toMatchObject({ ok: false, issues: [{ message: 'Unknown column [Notionl]' }] });
  expect(socket.request({ id: 3, type: 'context', sample: 2 })).toMatchObject({ gridId: 'orders', rowCount: 3, rows: [rows[0], rows[1]] });

  // A bad operation changes nothing.
  expect(socket.request({ id: 4, type: 'ops', from: 'claude-code', ops: [{ op: 'rule.add', rule: { id: 'r', name: 'R', target: 'colum', when: 'TRUE', style: {} } }] })).toMatchObject({
    applied: false,
    problems: [{ path: 'ops[0].rule.target' }],
  });
  expect(drafts).toEqual([]);

  const rule = { op: 'rule.add', rule: { id: 'sells', name: 'Sells over 1M', target: 'row', when: '[Notional] >= 1000000 AND [Side] = "SELL"', style: { color: 'red' } } };
  const r = socket.request({ id: 5, type: 'ops', from: 'claude-code', ops: [rule, { op: 'format.update', columns: ['notional'], patch: { bold: true } }] });
  expect(r).toMatchObject({ applied: true, changes: ['notional format: added (bold)', 'Rule “Sells over 1M”: added ([Notional] >= 1000000 AND [Side] = "SELL")'] });
  expect(store.layout.layout.rules).toHaveLength(1);
  expect(drafts.at(-1)).toMatchObject({ from: 'claude-code', changes: r.changes });

  // A second change from the same client joins the draft; Reject undoes both.
  socket.request({ id: 6, type: 'ops', from: 'claude-code', ops: [{ op: 'options.set', name: 'rowHeight', value: 30 }] });
  expect(drafts.at(-1)!.changes).toHaveLength(3);
  drafts.at(-1)!.reject();
  expect(drafts.at(-1)).toBeNull();
  expect(store.layout.layout.rules).toBeUndefined();
  expect(store.layout.layout.options).toBeUndefined();

  // Apply keeps them, as unsaved changes.
  socket.request({ id: 7, type: 'ops', from: 'Visual Studio Code', ops: [rule] });
  drafts.at(-1)!.apply();
  expect(drafts.at(-1)).toBeNull();
  expect(store.layout.layout.rules).toHaveLength(1);
  expect(store.layout.dirty).toBe(true);
  expect(socket.sent.filter((m) => m.type === 'result').map((m) => m.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
});

it('sends the layout as it changes, and keeps trying while the server is down', () => {
  vi.useFakeTimers();
  const { store, socket } = boot();
  socket.open();
  store.apply({ op: 'format.update', columns: ['notional'], patch: { bold: true } });
  vi.advanceTimersByTime(300);
  expect(socket.sent.at(-1)).toMatchObject({ type: 'layout', layoutName: 'Desk', layout: { columns: { notional: { format: { bold: true } } } } });
  // The server goes away: it tries again after a second, and says hello again.
  socket.onclose!();
  socket.readyState = 0;
  vi.advanceTimersByTime(1_000);
  socket.open();
  expect(socket.sent.at(-1)).toMatchObject({ type: 'hello' });
});
