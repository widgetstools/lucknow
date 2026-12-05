/**
 * The plan's budgets, held in headless Chromium:
 *   - live data updates render no React;
 *   - a layout with 60 columns and 20 rules loads in under 50 ms;
 *   - 50,000 rows with 20 rules and 5 calculated columns scroll at 60 fps.
 * (Live cues are in budget.test.tsx; alerts and aggregates in the unit tests.)
 */
import type { ColDef, GridApi } from 'ag-grid-community';
import type { Layout, Op } from '@widgetstools/grid-config';
import { Profiler } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { page } from 'vitest/browser';

import { columnDefs, makeOrders, type Order } from '../../demo/data';
import '../../demo/styles.css';
import { DataGrid, useDataGrid, type FormatStore } from '../../src';

let root: Root | null = null;
afterEach(() => {
  root?.unmount();
  root = null;
  localStorage.clear();
});

const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

/** Mounts a grid and waits for its first row; hands back its API, format store and React render count. */
async function show<T>(gridOptions: object, firstCell: string) {
  let api: GridApi<T> | null = null;
  let formats: FormatStore | null = null;
  const renders = { count: 0 };
  function Grab() {
    formats = useDataGrid().formats;
    return null;
  }
  const host = document.createElement('div');
  host.style.cssText = 'height: 600px';
  document.body.replaceChildren(host);
  root = createRoot(host);
  root.render(
    <Profiler id="grid" onRender={() => renders.count++}>
      <DataGrid<T> gridOptions={gridOptions} onGridReady={(a) => (api = a)}>
        <Grab />
      </DataGrid>
    </Profiler>,
  );
  await expect.element(page.getByRole('gridcell', { name: firstCell }).first()).toBeVisible();
  for (let i = 0; i < 5; i++) await frame();
  return { api: api! as GridApi<T>, formats: formats! as FormatStore, renders };
}

it('renders no React while live prices stream in', async () => {
  const { api, renders } = await show<Order>({ rowData: makeOrders(5_000), columnDefs, getRowId: (p: { data: Order }) => p.data.orderId }, 'ORD-000001');
  const before = renders.count;
  for (let b = 0; b < 20; b++) {
    const update = Array.from({ length: 200 }, (_, i) => {
      const row = api.getRowNode(`ORD-${String(((b * 37 + i) % 5_000) + 1).padStart(6, '0')}`)!.data!;
      return { ...row, price: Math.round(row.price * (b % 2 ? 0.99 : 1.01) * 100) / 100 };
    });
    api.applyTransaction({ update });
    await frame();
  }
  expect(renders.count - before).toBe(0);
});

it('loads a layout with 60 columns and 20 rules in under 50 ms', async () => {
  type Wide = Record<string, number | string>;
  const COLS = 60;
  const wideDefs: ColDef<Wide>[] = [{ field: 'id', headerName: 'Id' }, ...Array.from({ length: COLS - 1 }, (_, i) => ({ field: `c${i}`, headerName: `C${i}`, cellDataType: 'number' as const }))];
  const rows: Wide[] = Array.from({ length: 2_000 }, (_, r) => ({ id: `R${r}`, ...Object.fromEntries(Array.from({ length: COLS - 1 }, (_, i) => [`c${i}`, (r * 31 + i * 17) % 1000]) as [string, number][]) }));
  const { formats } = await show<Wide>({ rowData: rows, columnDefs: wideDefs, getRowId: (p: { data: Wide }) => String(p.data.id) }, 'R0');

  const layout: Layout = {
    schemaVersion: 1,
    columns: Object.fromEntries(Array.from({ length: COLS - 1 }, (_, i) => [`c${i}`, { format: i % 2 ? { bold: true, decimals: 1 } : { numberStyle: 'currency', currency: 'USD', align: 'right' }, header: { label: `Col ${i}` } }])),
    rules: Array.from({ length: 20 }, (_, i) => ({
      id: `r${i}`,
      name: `Rule ${i}`,
      target: i % 4 ? 'cells' : 'row',
      ...(i % 4 && { columns: [`c${i}`, `c${i + 20}`] }),
      when: `[C${i}] > ${400 + i * 20} AND [C${i + 1}] < 900`,
      style: { background: '#33221144', bold: i % 2 === 0 },
    })),
  };

  const times: number[] = [];
  for (let n = 0; n < 7; n++) {
    formats.layout.load({ schemaVersion: 1, columns: {} });
    await frame();
    const start = performance.now();
    formats.layout.load(layout);
    await new Promise((r) => requestAnimationFrame(r));
    times.push(performance.now() - start);
    await frame();
  }
  expect(document.querySelector('.ag-header-cell[col-id="c0"]')?.textContent).toContain('Col 0');
  const took = median(times.slice(2));
  console.log(`Layout with ${COLS} columns and 20 rules: ${took.toFixed(1)} ms to the next frame (median of 5)`);
  expect(took).toBeLessThan(50);
});

it('scrolls 50,000 rows with 20 rules and 5 calculated columns at 60 fps', async () => {
  const { api, formats } = await show<Order>({ rowData: makeOrders(50_000), columnDefs, getRowId: (p: { data: Order }) => p.data.orderId }, 'ORD-000001');
  const ops: Op[] = [
    { op: 'calc.add', id: 'value', name: 'Value', expression: '[Qty] * [Price]' },
    { op: 'calc.add', id: 'lots', name: 'Lots', expression: 'ROUND([Qty] / 100, 0)' },
    { op: 'calc.add', id: 'dir', name: 'Dir', expression: 'IF([Side] = "BUY", 1, -1)' },
    { op: 'calc.add', id: 'signed', name: 'Signed', expression: '[Dir] * [Value]' },
    { op: 'calc.add', id: 'tag', name: 'Tag', expression: '[Side] & " " & [Symbol]' },
    ...Array.from(
      { length: 20 },
      (_, i): Op => ({
        op: 'rule.add',
        rule: {
          id: `r${i}`,
          name: `Rule ${i}`,
          target: i % 3 ? 'cells' : 'row',
          ...(i % 3 && { columns: [['qty', 'price', 'notional', 'value'][i % 4]!] }),
          when: i % 2 ? `[Qty] > ${1000 + i * 300}` : `[Price] > ${100 + i * 30} AND [Side] = "${i % 4 ? 'SELL' : 'BUY'}"`,
          style: { background: '#22446655' },
        },
      }),
    ),
  ];
  formats.layout.apply(ops);
  for (let i = 0; i < 10; i++) await frame();
  // Calculated columns go at the right edge, past what is drawn: ask the grid.
  expect(['value', 'lots', 'dir', 'signed', 'tag'].every((id) => api.getColumn(id))).toBe(true);

  // AG Grid 36's scrolling element for the rows.
  const viewport = document.querySelector<HTMLElement>('.ag-grid-viewport');
  if (!viewport) throw new Error('No .ag-grid-viewport to scroll');
  const stamps: number[] = [];
  await new Promise<void>((done) => {
    const step = (t: number) => {
      stamps.push(t);
      viewport.scrollTop += 240;
      if (stamps.length < 150) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  });
  const gaps = stamps.slice(10).map((t, i) => t - stamps[i + 9]!);
  const typical = median(gaps);
  console.log(`Scrolling 50,000 rows, 20 rules, 5 calculated columns: median frame ${typical.toFixed(1)} ms over ${gaps.length} frames`);
  expect(viewport.scrollTop).toBeGreaterThan(20_000);
  // 60 fps is a frame every 16.7 ms; a little slack for the timer's own jitter.
  expect(typical).toBeLessThan(17.5);
}, 60_000);
