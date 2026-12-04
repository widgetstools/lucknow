/**
 * The live cues phase's budget, in headless Chromium: up ticks flash green and down ticks red on a
 * 50,000-row book, and the cues add at most the update budget (2 ms) to each batch of updates.
 * Not a snapshot: it times the same 500-row price batches on a plain grid and on one with every cue.
 */
import type { GridApi } from 'ag-grid-community';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { page } from 'vitest/browser';

import { columnDefs, makeOrders, type Order } from '../../demo/data';
import '../../demo/styles.css';
import { DataGrid } from '../../src';

const ROWS = 50_000;
const BATCH = 500;
const BUDGET_MS = 2;

let root: Root | null = null;
afterEach(() => {
  root?.unmount();
  root = null;
  localStorage.clear();
});

const cues = {
  seedVersion: 1,
  grids: {
    cues: {
      defaultLayout: 'live',
      layouts: [
        {
          id: 'live',
          name: 'Live',
          columns: {
            side: { cells: { parts: ['pill'], pills: { BUY: 'green', SELL: 'red' } } },
            qty: { cells: { parts: ['value', 'bar'] } },
            price: { cells: { parts: ['change', 'value', 'spark', 'heat'], flash: 'tick' } },
          },
          rules: [
            { id: 'big', name: 'Big', target: 'cells', columns: ['qty'], when: '[Qty] > 4000', style: { bold: true }, mark: 'orange', flash: true },
            { id: 'px', name: 'Pricey', target: 'cells', columns: ['price'], when: '[Price] > 400', style: {}, format: { decimals: 0, prefix: '~' } },
          ],
          theme: { density: 'compact' },
        },
      ],
    },
  },
};

async function show(gridId: string, seed: object): Promise<GridApi<Order>> {
  let api: GridApi<Order> | null = null;
  const host = document.createElement('div');
  host.style.cssText = 'height: 600px';
  document.body.replaceChildren(host);
  root = createRoot(host);
  root.render(<DataGrid<Order> gridId={gridId} seed={seed as never} gridOptions={{ rowData: makeOrders(ROWS), columnDefs, getRowId: (p) => p.data.orderId }} onGridReady={(a) => (api = a)} />);
  await expect.element(page.getByRole('gridcell', { name: 'ORD-000001' })).toBeVisible();
  return api!;
}

/** Milliseconds for each of `n` synchronous 500-row price batches; the first rows move up on even batches, down on odd. */
async function time(api: GridApi<Order>, n: number): Promise<number[]> {
  const out: number[] = [];
  for (let b = 0; b < n; b++) {
    const from = (b * 997) % (ROWS - BATCH);
    const pick = [...Array.from({ length: 10 }, (_, i) => i), ...Array.from({ length: BATCH - 10 }, (_, i) => from + 10 + i)];
    const update = pick.map((i) => {
      const row = api.getRowNode(`ORD-${String(i + 1).padStart(6, '0')}`)!.data!;
      return { ...row, price: Math.round(row.price * (b % 2 ? 0.99 : 1.01) * 100) / 100 };
    });
    const start = performance.now();
    api.applyTransaction({ update });
    out.push(performance.now() - start);
    // Let the frame finish (cell renders, flashes, the runtime's repaint) before the next batch.
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
  }
  return out;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

it(`flashes up and down ticks on ${ROWS.toLocaleString('en')} live rows within the update budget`, async () => {
  const plain = await show('plain', { seedVersion: 1, grids: {} });
  await time(plain, 5);
  const base = median(await time(plain, 30));
  root!.unmount();

  const api = await show('cues', cues);
  await time(api, 5);
  const cell = () => document.querySelector('.ag-row[row-id="ORD-000001"] .ag-cell[col-id="price"]')!;
  await time(api, 1); // even: up
  expect(cell().classList.contains('wt-dg-up')).toBe(true);
  await time(api, 2); // even then odd: down
  expect(cell().classList.contains('wt-dg-down')).toBe(true);
  expect(cell().querySelector('svg polyline')).not.toBeNull();
  const live = median(await time(api, 30));

  console.log(`${BATCH}-row batch on ${ROWS.toLocaleString('en')} rows: plain ${base.toFixed(2)} ms, with every cue ${live.toFixed(2)} ms (median of 30)`);
  expect(live - base).toBeLessThan(BUDGET_MS);
});
