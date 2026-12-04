/**
 * Excel export keeps the layout's look, in headless Chromium (colors need a real browser to
 * resolve): number formats as Excel codes, dates as dates, rule fills and text styles. The grid
 * writes the .xlsx uncompressed, so its XML can be read from the file directly.
 */
import type { GridApi } from 'ag-grid-community';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { page } from 'vitest/browser';

import { columnDefs, makeOrders, type Order } from '../../demo/data';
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
    xl: {
      defaultLayout: 'x',
      layouts: [
        {
          id: 'x',
          name: 'Excel',
          templates: { house: { name: 'House', format: { bold: true, align: 'right' } } },
          columns: {
            price: { templates: ['house'], format: { numberStyle: 'currency', currency: 'EUR', decimals: 2 } },
            qty: { format: { numberStyle: 'number', decimals: 0, thousands: true, signColors: true } },
            time: { format: { code: 'hh:mm:ss' } },
          },
          rules: [{ id: 'big', name: 'Big', target: 'cells', columns: ['qty'], when: '[Qty] > 4000', style: { background: '#ffcc00', color: '#112233' } }],
        },
      ],
    },
  },
};

it('exports formats as Excel codes, times as dates, and rule fills and text', async () => {
  let api: GridApi<Order> | null = null;
  const host = document.createElement('div');
  host.style.cssText = 'height: 400px';
  document.body.replaceChildren(host);
  root = createRoot(host);
  const rows = makeOrders(20);
  root.render(<DataGrid<Order> gridId="xl" seed={seed as never} gridOptions={{ rowData: rows, columnDefs, getRowId: (p) => p.data.orderId }} onGridReady={(a) => (api = a)} />);
  await expect.element(page.getByRole('gridcell', { name: 'ORD-000001' })).toBeVisible();
  // The layout loads after the grid: wait for its euro prices.
  await expect.poll(() => document.querySelector('.ag-cell[col-id="price"]')?.textContent).toMatch(/€/);

  const blob = api!.getDataAsExcel() as Blob;
  const xml = (await blob.text()).replace(/\r?\n/g, '');
  // Number formats, with the euro sign and sign colors.
  expect(xml).toContain('formatCode="&quot;€&quot;#,##0.00"');
  expect(xml).toContain('formatCode="[Color10]#,##0;[Red]-#,##0;#,##0"');
  expect(xml).toContain('formatCode="hh:mm:ss"');
  // The rule's fill and text color; the template's bold and right alignment.
  expect(xml).toMatch(/<fgColor rgb="FFFFCC00"\/>/);
  expect(xml).toMatch(/<color rgb="FF112233"\/>/);
  expect(xml).toMatch(/<b\/>/);
  expect(xml).toMatch(/horizontal="right"/);
  // Prices go as numbers and times as date cells, not as the text the grid shows.
  const price = rows[0]!.price;
  expect(xml).toMatch(new RegExp(`<c r="G2" t="n" s="\\d+"><v>${price}</v>`));
  expect(xml).not.toContain(`€${price.toFixed(2)}`);
  expect(xml).toContain(`<c r="B2" t="d" s="1"><v>1970-01-01T${rows[0]!.time}</v>`);
});
