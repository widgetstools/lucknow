/**
 * The alert delivery and row links phase's done-when, in headless Chromium: a fast market cannot
 * flood the toasts (the bell counts every alert, the toasts stay within the limit, and pause holds
 * them back), and clicking an order shows its fills in a linked grid.
 */
import type { GridApi } from 'ag-grid-community';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { columnDefs, fillColumnDefs, makeFills, makeOrders, type Fill, type Order } from '../../demo/data';
import '../../demo/styles.css';
import { DataGrid } from '../../src';

let root: Root | null = null;
afterEach(() => {
  root?.unmount();
  root = null;
  localStorage.clear();
});

const seed = {
  seedVersion: 1,
  grids: {
    'lk-orders': {
      defaultLayout: 'o',
      layouts: [{ id: 'o', name: 'Desk', alerts: [{ id: 'cxl', name: 'Cancelled', scope: 'row', when: '[Status] = "CANCELLED"', severity: 'warning', message: '{Order} cancelled' }] }],
    },
    'lk-fills': {
      defaultLayout: 'f',
      layouts: [{ id: 'f', name: 'Fills', link: { grid: 'lk-orders', match: [{ column: 'orderId', from: 'orderId' }], empty: 'none' } }],
    },
  },
};

async function mount() {
  const orders = makeOrders(1_000);
  const fills = makeFills(orders);
  const apis: { orders?: GridApi<Order>; fills?: GridApi<Fill> } = {};
  const host = document.createElement('div');
  host.style.cssText = 'height: 900px; width: 1400px; display: flex; flex-direction: column; gap: 4px';
  document.body.replaceChildren(host);
  root = createRoot(host);
  root.render(
    <>
      <div style={{ height: 520 }}>
        <DataGrid<Order>
          title="Orders"
          gridId="lk-orders"
          seed={seed as never}
          toolbars={{ format: false, edit: false }}
          gridOptions={{ rowData: orders, columnDefs, getRowId: (p) => p.data.orderId }}
          onGridReady={(a) => (apis.orders = a)}
        />
      </div>
      <div style={{ height: 360 }}>
        <DataGrid<Fill>
          title="Fills"
          gridId="lk-fills"
          seed={seed as never}
          toolbars={{ format: false, edit: false }}
          gridOptions={{ rowData: fills, columnDefs: fillColumnDefs, getRowId: (p) => p.data.fillId }}
          onGridReady={(a) => (apis.fills = a)}
        />
      </div>
    </>,
  );
  await expect.poll(() => !!apis.orders && !!apis.fills).toBe(true);
  // The grid may be made again as its layout loads: always the latest API.
  return { orders, fills, o: () => apis.orders!, f: () => apis.fills! };
}

it('clicking an order shows its fills in the linked grid', async () => {
  const { orders, fills, o, f } = await mount();
  const chip = page.getByRole('button', { name: /^Orders/ });
  // Before an order is picked, the fills grid shows none (the link's "no rows").
  await expect.element(chip).toHaveTextContent('Ordersno row picked');
  await expect.poll(() => f().getDisplayedRowCount()).toBe(0);

  const filled = orders.filter((r) => r.status === 'FILLED');
  const pickRow = async (order: Order) => {
    const index = o().getRowNode(order.orderId)!.rowIndex!;
    o().ensureIndexVisible(index);
    await page.elementLocator(document.querySelector(`[row-id="${order.orderId}"] [col-id="symbol"]`)!).click();
  };
  await pickRow(filled[0]!);
  await expect.element(chip).toHaveTextContent(`Orders${filled[0]!.orderId}`);
  const mine = (id: string) => fills.filter((x) => x.orderId === id).length;
  await expect.poll(() => f().getDisplayedRowCount()).toBe(mine(filled[0]!.orderId));
  expect(mine(filled[0]!.orderId)).toBeGreaterThan(0);

  // The arrow keys move the pick too.
  await userEvent.keyboard('{ArrowDown}');
  const next = o().getDisplayedRowAtIndex(o().getRowNode(filled[0]!.orderId)!.rowIndex! + 1)!.data!;
  await expect.poll(() => f().getDisplayedRowCount()).toBe(mine(next.orderId));

  // The chip stops following for now: every fill shows. Clicking it again follows again.
  await chip.click();
  await expect.element(chip).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => f().getDisplayedRowCount()).toBe(fills.length);
  await chip.click();
  await expect.poll(() => f().getDisplayedRowCount()).toBe(mine(next.orderId));
});

it('keeps a flood of alerts to a few toasts, counts them on the bell, and pauses them', async () => {
  const { orders, o } = await mount();
  // The bell shows once the layout's alert is in: only then does a change fire it.
  const bell = page.getByRole('button', { name: /^Alerts/ }).first();
  await expect.element(bell).toHaveAttribute('aria-label', 'Alerts');
  const open = orders.filter((r) => r.status !== 'CANCELLED').slice(0, 200);
  o().applyTransaction({ update: open.map((r) => ({ ...r, status: 'CANCELLED' })) });

  await expect.element(bell).toHaveAttribute('aria-label', 'Alerts, 200 unread');
  // At most five toasts in ten seconds (the default limit), whatever the flood.
  expect(document.querySelectorAll('.wt-dg-toast').length).toBe(4);
  await expect.element(page.getByRole('status').first()).toBeVisible();

  // Opening the bell lists the latest and marks them read.
  await bell.click();
  await expect.element(page.getByText('Latest 20 of 200')).toBeVisible();
  await expect.element(page.getByRole('menuitem', { name: new RegExp(`^${open[199]!.orderId} cancelled`) })).toBeVisible();
  await page.getByRole('menuitemradio', { name: /Pause toasts/ }).click();
  await userEvent.keyboard('{Escape}');
  await expect.element(bell).toHaveAttribute('aria-label', 'Alerts, toasts paused');

  // Paused: alerts still count, no new toast shows.
  const before = document.querySelectorAll('.wt-dg-toast').length;
  const more = orders.filter((r) => r.status !== 'CANCELLED').slice(200, 210);
  o().applyTransaction({ update: more.map((r) => ({ ...r, status: 'CANCELLED' })) });
  await expect.element(bell).toHaveAttribute('aria-label', 'Alerts, 10 unread, toasts paused');
  expect(document.querySelectorAll('.wt-dg-toast').length).toBe(before);
});
