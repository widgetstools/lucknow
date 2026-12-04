/**
 * The views and filters phase's done-when, in headless Chromium: a pill such as “Open orders”
 * shows its live count and applies in one click. Also: rules that leave rows out or delete them,
 * typed filters in the filter row (>4000, 100..200), and saving the column filters as a pill.
 */
import type { GridApi } from 'ag-grid-community';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { columnDefs, makeOrders, type Order } from '../../demo/data';
import '../../demo/styles.css';
import { DataGrid } from '../../src';

let root: Root | null = null;
afterEach(() => {
  root?.unmount();
  root = null;
  localStorage.clear();
});

const OPEN = (r: Order) => r.status === 'NEW' || r.status === 'PARTIALLY_FILLED';

const seed = (rules: object[] = []) => ({
  seedVersion: 1,
  grids: {
    vw: {
      defaultLayout: 'v',
      layouts: [
        {
          id: 'v',
          name: 'Views',
          views: [
            { id: 'open', name: 'Open orders', when: '[Status] IN ("NEW", "PARTIALLY_FILLED")', color: 'green' },
            { id: 'big', name: 'Big', when: '[Qty] >= 4000' },
          ],
          rules,
        },
      ],
    },
  },
});

async function mount(rows: Order[], rules?: object[]) {
  let api: GridApi<Order> | null = null;
  const host = document.createElement('div');
  host.style.cssText = 'height: 500px; width: 1400px';
  document.body.replaceChildren(host);
  root = createRoot(host);
  root.render(<DataGrid<Order> gridId="vw" seed={seed(rules) as never} gridOptions={{ rowData: rows, columnDefs, getRowId: (p) => p.data.orderId }} onGridReady={(a) => (api = a)} />);
  await expect.element(page.getByRole('button', { name: /^Open orders/ })).toBeVisible();
  return () => api!;
}

const shown = (api: GridApi<Order>) => api.getDisplayedRowCount();
const all = (api: GridApi<Order>) => {
  const out: Order[] = [];
  api.forEachNode((n) => n.data && out.push(n.data));
  return out;
};

it('shows a saved filter as a pill with its live count, applied in one click', async () => {
  const rows = makeOrders(2_000);
  const api = await mount(rows);
  const pill = page.getByRole('button', { name: /^Open orders/ });
  const open = rows.filter(OPEN).length;
  await expect.element(pill).toHaveTextContent(`Open orders${open.toLocaleString('en-US')}`);
  await expect.element(pill).toHaveAttribute('aria-pressed', 'false');

  // One click: only its rows.
  await pill.click();
  await expect.element(pill).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => shown(api())).toBe(open);
  expect(all(api()).length).toBe(2_000);

  // Live: a filled order reopens, and the count follows within a quarter second.
  const filled = rows.find((r) => r.status === 'FILLED')!;
  api().applyTransaction({ update: [{ ...filled, status: 'NEW' }] });
  await expect.element(pill).toHaveTextContent(`Open orders${(open + 1).toLocaleString('en-US')}`);
  expect(shown(api())).toBe(open + 1);

  // Two pills: both must hold. Then off again: every row.
  await page.getByRole('button', { name: /^Big/ }).click();
  const both = all(api()).filter((r) => OPEN(r) && r.qty >= 4000).length;
  await expect.poll(() => shown(api())).toBe(both);
  await pill.click();
  await page.getByRole('button', { name: /^Big/ }).click();
  await expect.poll(() => shown(api())).toBe(2_000);
});

it('leaves rows out while a rule holds, and deletes rows as they start to match', async () => {
  const rows = makeOrders(500);
  const api = await mount(rows, [
    { id: 'rule-1', name: 'Hide cancelled', target: 'exclude', when: '[Status] = "CANCELLED"', style: {} },
    { id: 'rule-2', name: 'Drop empty', target: 'delete', when: '[Qty] = 0', style: {} },
  ]);
  const cancelled = rows.filter((r) => r.status === 'CANCELLED').length;
  await expect.poll(() => shown(api())).toBe(500 - cancelled);

  // Cancelling an order leaves it out; reopening brings it back.
  const one = rows.find((r) => r.status === 'NEW')!;
  api().applyTransaction({ update: [{ ...one, status: 'CANCELLED' }] });
  await expect.poll(() => shown(api())).toBe(499 - cancelled);
  api().applyTransaction({ update: [{ ...one, status: 'NEW' }] });
  await expect.poll(() => shown(api())).toBe(500 - cancelled);

  // An order whose quantity drops to zero is deleted from the grid.
  api().applyTransaction({ update: [{ ...one, qty: 0 }] });
  await expect.poll(() => api().getRowNode(one.orderId)).toBeUndefined();
  expect(all(api()).length).toBe(499);
});

it('reads typed filters in the filter row, and saves the column filters as a pill', async () => {
  const rows = makeOrders(1_000);
  const api = await mount(rows);
  await page.getByRole('button', { name: 'Filter row' }).click();
  const qty = page.getByRole('textbox', { name: 'Qty filter' });
  await qty.fill('>4000');
  await userEvent.keyboard('{Enter}');
  const big = rows.filter((r) => r.qty > 4000);
  await expect.poll(() => shown(api())).toBe(big.length);
  expect(api().getColumnFilterModel('qty')).toEqual({ filterType: 'number', type: 'greaterThan', filter: 4000 });

  const price = page.getByRole('textbox', { name: 'Price filter' });
  await price.fill('100..200');
  await userEvent.keyboard('{Enter}');
  const both = big.filter((r) => r.price >= 100 && r.price <= 200);
  await expect.poll(() => shown(api())).toBe(both.length);

  // Text it can't read is marked and leaves the filter alone.
  await price.fill('lots');
  await userEvent.keyboard('{Enter}');
  await expect.element(price).toHaveAttribute('aria-invalid', 'true');
  expect(shown(api())).toBe(both.length);
  await price.fill('100..200');
  await userEvent.keyboard('{Enter}');

  // Save filter: the column filters become a pill, which now does the filtering.
  await page.getByRole('button', { name: 'Save filter' }).click();
  await page.getByRole('textbox', { name: 'Filter name' }).fill('Big and cheap');
  await userEvent.keyboard('{Enter}');
  const pill = page.getByRole('button', { name: /^Big and cheap/ });
  await expect.element(pill).toHaveTextContent(`Big and cheap${both.length}`);
  expect(api().getFilterModel()).toEqual({});
  await pill.click();
  await expect.poll(() => shown(api())).toBe(both.length);
});
