/**
 * The bulk editing phase's done-when, in headless Chromium: repricing 500 selected orders is one
 * previewed, checked change, listed in the journal and undone in one step. Also: a check refuses
 * cells, typed edits and keys land in the same journal, and ⌘Z / Ctrl+Z undoes them.
 */
import type { GridApi } from 'ag-grid-community';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { columnDefs, makeOrders, type Order } from '../../demo/data';
import '../../demo/styles.css';
import { DataGrid } from '../../src';

let root: Root | null = null;
const text = (selector: string) => document.querySelector(selector)?.textContent ?? '';
afterEach(() => {
  root?.unmount();
  root = null;
  localStorage.clear();
});

const seed = {
  seedVersion: 1,
  grids: {
    ed: {
      defaultLayout: 'e',
      layouts: [
        {
          id: 'e',
          name: 'Edits',
          columns: { price: { editing: { checks: [{ id: 'pos', when: '[Price] <= 0', action: 'block', message: 'Price must be above zero' }] } } },
          edit: {
            keys: [
              { id: 'k-plus', key: '+', op: 'add', value: 0.01, columns: ['price'] },
              { id: 'k-H', key: 'H', op: 'multiply', value: 100, columns: ['qty'] },
            ],
          },
        },
      ],
    },
  },
};

async function mount(count: number) {
  let api: GridApi<Order> | null = null;
  const host = document.createElement('div');
  host.style.cssText = 'height: 500px';
  document.body.replaceChildren(host);
  root = createRoot(host);
  const rows = makeOrders(count);
  const before = rows.map((r) => r.price);
  root.render(<DataGrid<Order> gridId="ed" seed={seed as never} gridOptions={{ rowData: rows, columnDefs, getRowId: (p) => p.data.orderId }} onGridReady={(a) => (api = a)} />);
  await expect.element(page.getByRole('gridcell', { name: 'ORD-000001' })).toBeVisible();
  await expect.poll(() => api!.getGridOption('defaultColDef')).toBeTruthy();
  await page.getByRole('button', { name: 'Editing off' }).click();
  const price = (i: number) => api!.getDisplayedRowAtIndex(i)!.data!.price;
  return { api: () => api!, before, price };
}

it('reprices 500 selected orders as one previewed, checked change, journalled and undone in one step', async () => {
  const { api, before, price } = await mount(2_000);
  api().addCellRange({ rowStartIndex: 0, rowEndIndex: 499, columns: ['price'] });
  await expect.element(page.getByText('500 cells', { exact: true })).toBeVisible();

  // A check refuses every cell: nothing to apply.
  await page.getByRole('radio', { name: 'Multiply' }).click();
  await page.getByRole('textbox', { name: 'Edit value' }).fill('-1');
  await userEvent.keyboard('{Enter}');
  const preview = page.getByRole('dialog', { name: 'Edit preview' });
  await expect.poll(() => text('.wt-dg-edit-preview')).toContain('500 cells left alone: Price must be above zero');
  await expect.element(preview.getByRole('button', { name: 'Apply 0 changes' })).toBeDisabled();

  // Above the threshold (50), the change shows its preview and waits.
  await page.getByRole('textbox', { name: 'Edit value' }).fill('1.01');
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => text('.wt-dg-edit-preview')).toContain('Price × 1.01: 500 cells change');
  expect(price(0)).toBe(before[0]);
  const t0 = performance.now();
  await preview.getByRole('button', { name: 'Apply 500 changes' }).click();
  await expect.poll(() => price(499)).toBe(+(before[499]! * 1.01).toPrecision(15));
  // One transaction: the click, the write and the repaint stay well under half a second.
  expect(performance.now() - t0).toBeLessThan(500);
  for (const i of [0, 250, 499]) expect(price(i)).toBe(+(before[i]! * 1.01).toPrecision(15));
  expect(price(500)).toBe(before[500]);
  await expect.element(page.getByRole('button', { name: /^Edit history/ })).toHaveTextContent('1 to undo');

  // The journal lists it as one entry of 500 cells.
  await page.getByRole('button', { name: /^Edit history/ }).click();
  await expect.poll(() => text('.wt-dg-history tbody')).toMatch(/^[\d:]+\s?[AP]?M?Edit barPrice × 1\.01500500 rows——Done/);
  await userEvent.keyboard('{Escape}');

  // One undo puts all 500 back.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => price(499)).toBe(before[499]);
  for (const i of [0, 250]) expect(price(i)).toBe(before[i]);
  await page.getByRole('button', { name: /^Edit history/ }).click();
  await expect.poll(() => text('.wt-dg-history tbody')).toContain('Undone');
});

it('records typed edits and keys in one journal, and undoes them with the keyboard', async () => {
  const { api, before, price } = await mount(20);
  const qty = api().getDisplayedRowAtIndex(1)!.data!.qty;

  // + nudges the focused price; H multiplies the focused quantity by 100.
  await page
    .getByRole('gridcell', { name: String(before[0]) })
    .first()
    .click();
  await userEvent.keyboard('+');
  await expect.poll(() => price(0)).toBe(+(before[0]! + 0.01).toPrecision(15));
  api().setFocusedCell(1, 'qty');
  api().clearCellSelection();
  (document.querySelector('.ag-row[row-index="1"] [col-id="qty"]') as HTMLElement).focus();
  await userEvent.keyboard('h');
  await expect.poll(() => api().getDisplayedRowAtIndex(1)!.data!.qty).toBe(qty * 100);
  expect(api().getEditingCells()).toEqual([]);

  // A typed edit joins them.
  api().startEditingCell({ rowIndex: 2, colKey: 'price', key: '1' });
  await userEvent.keyboard('23{Enter}');
  await expect.poll(() => price(2)).toBe(123);
  await expect.element(page.getByRole('button', { name: /^Edit history/ })).toHaveTextContent('3 to undo');
  await page.getByRole('button', { name: /^Edit history/ }).click();
  await expect.poll(() => text('.wt-dg-history tbody')).toMatch(/CellPrice1ORD-000003.*ShortcutH × 1001ORD-000002.*Nudge\+ \+ 0\.011ORD-000001/);
  // Undo to the nudge: all three go.
  await page.getByRole('button', { name: /Undo to here: \+/ }).click();
  await expect.poll(() => price(0)).toBe(before[0]);
  expect(price(2)).toBe(before[2]);
  expect(api().getDisplayedRowAtIndex(1)!.data!.qty).toBe(qty);
  await userEvent.keyboard('{Escape}');

  // Redo with the keyboard while the grid has focus.
  (document.querySelector('.ag-row[row-index="0"] [col-id="price"]') as HTMLElement).focus();
  await userEvent.keyboard('{Control>}y{/Control}');
  await expect.poll(() => price(0)).toBe(+(before[0]! + 0.01).toPrecision(15));
});
