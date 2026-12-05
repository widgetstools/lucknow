import { AllEnterpriseModule } from 'ag-grid-enterprise';
import { createGrid, type ColDef, type GridApi } from 'ag-grid-community';
import type { AssistantEvent } from '@widgetstools/grid-config';
import { afterEach, expect, it, vi } from 'vitest';

import { askAssistant, explainFocusedRow, gridContext, starters } from '../src/assistant';
import { bindColumns, ColumnSync } from '../src/columns';
import { EditingDefs } from '../src/editing';
import { ExpressionRuntime } from '../src/expressions';
import { FormatStore } from '../src/format';

interface Row {
  id: string;
  account: string;
  side: string;
  notional: number;
  pnl: number;
}
const columnDefs: ColDef<Row>[] = [
  { field: 'id' },
  { field: 'account' },
  { field: 'side' },
  { field: 'notional', cellDataType: 'number' },
  { field: 'pnl', headerName: 'P&L', cellDataType: 'number' },
];
const rows: Row[] = [
  { id: 'ORD-1', account: 'ACC-A', side: 'SELL', notional: 2_000_000, pnl: -500 },
  { id: 'ORD-2', account: 'ACC-B', side: 'BUY', notional: 500_000, pnl: 1200 },
  { id: 'ORD-3', account: 'ACC-A', side: 'SELL', notional: 100, pnl: 0 },
];

let done: (() => void)[] = [];
afterEach(() => {
  done.forEach((f) => f());
  done = [];
  vi.unstubAllGlobals();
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
  done.push(() => (detach(), unbind(), api.destroy()));
  return { api, store, runtime };
}

it('shares columns with statistics and sample rows, and never a held-back column', () => {
  const { api, store, runtime } = boot();
  const ctx = gridContext(api, runtime, store.layout.layout, { url: '/x', holdBack: ['account'], sample: 2 }, { gridId: 'orders', title: 'Orders' });
  expect(ctx.columns.map((c) => c.id)).toEqual(['id', 'side', 'notional', 'pnl']);
  expect(ctx.heldBack).toEqual(['Account']);
  expect(ctx.rowCount).toBe(3);
  expect(ctx.rows).toEqual([
    { id: 'ORD-1', side: 'SELL', notional: 2_000_000, pnl: -500 },
    { id: 'ORD-2', side: 'BUY', notional: 500_000, pnl: 1200 },
  ]);
  expect(ctx.columns.find((c) => c.id === 'notional')!.stats).toEqual({ min: 100, max: 2_000_000, mean: 833_366.67 });
  expect(ctx.columns.find((c) => c.id === 'side')!.stats).toEqual({
    distinct: 2,
    top: [
      ['SELL', 2],
      ['BUY', 1],
    ],
  });
  expect(JSON.stringify(ctx)).not.toContain('ACC-');
  // Starters come from the columns: one that goes both ways, one in the millions.
  expect(starters(ctx)).toEqual(['Color P&L by sign', 'Show Notional in millions']);
});

it('explains the focused row from the rules that hold for it', () => {
  const { api, store, runtime } = boot();
  store.apply({ op: 'rule.add', rule: { id: 'sells', name: 'Big sells', target: 'row', when: '[Notional] >= 1000000 AND [Side] = "SELL"', style: { color: 'red' } } });
  expect(explainFocusedRow(api, runtime)).toBeNull();
  api.setFocusedCell(0, 'side');
  expect(explainFocusedRow(api, runtime)).toMatchObject({
    label: 'ORD-1',
    rules: [
      {
        name: 'Big sells',
        values: [
          ['Notional', 2_000_000],
          ['Side', 'SELL'],
        ],
      },
    ],
  });
  api.setFocusedCell(1, 'side');
  expect(explainFocusedRow(api, runtime)).toEqual({ label: 'ORD-2', rules: [] });
});

it('reads the stream line by line, and turns failures into an error event', async () => {
  const lines = [
    { type: 'text', text: 'Hi' },
    { type: 'status', text: 'Checking' },
    { type: 'done', history: [] },
  ]
    .map((e) => JSON.stringify(e))
    .join('\n');
  const chunks = [lines.slice(0, 7), lines.slice(7, 40), lines.slice(40)];
  const fetch = vi.fn(async () => new Response(new ReadableStream({ start: (c) => (chunks.forEach((x) => c.enqueue(new TextEncoder().encode(x))), c.close()) })));
  vi.stubGlobal('fetch', fetch);
  const ask = async () => {
    const events: AssistantEvent[] = [];
    await askAssistant({ url: '/api/a', headers: () => ({ authorization: 'Bearer t' }) }, { prompt: 'hi', context: {} as never }, (e) => events.push(e), new AbortController().signal);
    return events;
  };
  expect((await ask()).map((e) => e.type)).toEqual(['text', 'status', 'done']);
  expect(fetch).toHaveBeenCalledWith('/api/a', expect.objectContaining({ method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer t' } }));

  fetch.mockImplementationOnce(async () => new Response('The request is too large.', { status: 413 }));
  expect(await ask()).toEqual([{ type: 'error', message: 'The request is too large.' }]);
  fetch.mockImplementationOnce(async () => Promise.reject(new TypeError('Failed to fetch')));
  expect(await ask()).toEqual([{ type: 'error', message: 'Can’t reach the assistant. Check the connection and try again.' }]);
});
