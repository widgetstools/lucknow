/**
 * Visual snapshots of the grid and the column sheet, in dark and light, in headless Chromium.
 * They catch what unit tests can't: an AG Grid upgrade moving header markup, a theme change losing
 * the grid lines, the sheet losing contrast. Update the references with `npm run test:visual:update`
 * after a change you mean to make, and look at the new images before committing them.
 */
import type { GridApi, GridOptions } from 'ag-grid-community';
import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { columnDefs, makeOrders, type Order } from '../../demo/data';
import seed from '../../demo/seed.json';
import '../../demo/styles.css';
import { DataGrid } from '../../src';

// Still frames: no slide-ins, fades, caret blinks or cell flashes.
const still = document.createElement('style');
still.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }';
document.head.append(still);

let root: Root | null = null;
afterEach(() => {
  root?.unmount();
  root = null;
  localStorage.clear();
});

async function show(scheme: 'dark' | 'light', withSeed: object = seed): Promise<GridApi<Order>> {
  let api: GridApi<Order> | null = null;
  document.documentElement.classList.toggle('dark', scheme === 'dark');
  document.body.style.margin = '0';
  const host = document.createElement('div');
  host.className = 'bg-background text-xs';
  host.style.cssText = 'height: 600px; padding: 4px';
  document.body.replaceChildren(host);
  const gridOptions: GridOptions<Order> = { rowData: makeOrders(16), columnDefs, getRowId: (p) => p.data.orderId };
  root = createRoot(host);
  root.render(
    <StrictMode>
      <DataGrid<Order>
        title="Orders"
        gridId={`visual-${scheme}`}
        seed={withSeed as typeof seed}
        studio={() => import('@widgetstools/datagrid-studio')}
        gridOptions={gridOptions}
        colorScheme={scheme}
        onGridReady={(a) => (api = a)}
      />
    </StrictMode>,
  );
  await expect.element(page.getByRole('gridcell', { name: 'ORD-000001' })).toBeVisible();
  await document.fonts.ready;
  // The pointer stays where the last test left it: park it in the corner, off every row.
  await userEvent.hover(page.elementLocator(host), { position: { x: 1, y: 1 } });
  return api!;
}

/** A seed whose grid opens with live cues: side pills, qty bars and a corner mark, price sparklines and heat, compact rows. */
const cuesSeed = (scheme: string) => ({
  seedVersion: 1,
  grids: {
    [`visual-${scheme}`]: {
      defaultLayout: 'cues',
      layouts: [
        {
          id: 'cues',
          name: 'Live cues',
          columns: {
            side: { cells: { parts: ['pill'], pills: { BUY: 'var(--positive, #16a34a)', SELL: 'var(--negative, #dc2626)' } } },
            qty: { cells: { parts: ['value', 'bar'] } },
            price: { cells: { parts: ['value', 'spark', 'heat'], flash: 'tick' } },
          },
          rules: [{ id: 'big', name: 'Big', target: 'cells', columns: ['qty'], when: '[Qty] > 5000', style: {}, mark: 'var(--warning, #d4a017)' }],
          theme: { density: 'compact' },
        },
      ],
    },
  },
});

describe.each(['dark', 'light'] as const)('%s', (scheme) => {
  it('draws the header band, column dividers and row lines', async () => {
    await show(scheme);
    await expect.element(page.getByRole('treegrid').or(page.getByRole('grid')).first()).toMatchScreenshot(`grid-${scheme}`);
  });

  it('draws the toolbars with clear labels, icons and field edges', async () => {
    await show(scheme);
    await page.getByRole('gridcell', { name: 'ORD-000001' }).click();
    await expect.element(page.getByRole('toolbar').first()).toBeVisible();
    await expect.element(page.elementLocator(document.querySelector('.wt-dg-head')!)).toMatchScreenshot(`toolbars-${scheme}`);
  });

  it('draws the column sheet over the grid', async () => {
    await show(scheme);
    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: /^Customize / });
    await expect.element(sheet).toBeVisible();
    await expect.element(sheet).toMatchScreenshot(`column-sheet-${scheme}`);
  });

  it('draws the column list beside the group editor', async () => {
    await show(scheme);
    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    await page.getByRole('button', { name: 'All columns' }).click();
    await page.getByRole('checkbox', { name: 'Select Qty' }).click();
    await page.getByRole('checkbox', { name: 'Select Price' }).click();
    await page.getByRole('button', { name: 'Group 2 selected' }).click();
    await expect.element(page.getByRole('dialog', { name: 'Customize group Group 1' })).toBeVisible();
    await expect.element(page.elementLocator(document.querySelector('.wt-dg-main')!)).toMatchScreenshot(`column-groups-${scheme}`);
  });

  it('draws the editing tab and the alerts panel', async () => {
    await show(scheme);
    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    await page.getByRole('tab', { name: 'Editing' }).click();
    await page.getByRole('button', { name: 'Add check' }).click();
    const sheet = page.getByRole('dialog', { name: /^Customize / });
    await expect.element(sheet.getByRole('list').first()).toBeVisible();
    await expect.element(sheet).toMatchScreenshot(`editing-tab-${scheme}`);

    await page.getByRole('button', { name: 'More column actions' }).click();
    await page.getByRole('menuitem', { name: 'Alerts…' }).click();
    await page.getByRole('button', { name: 'New alert' }).first().click();
    const alerts = page.getByRole('dialog', { name: 'Alerts' });
    await expect.element(alerts.getByRole('textbox', { name: 'Alert name' })).toBeVisible();
    await expect.element(alerts).toMatchScreenshot(`alerts-panel-${scheme}`);
  });

  it('draws the grid options panel, its rebuild question and the command palette', async () => {
    await show(scheme);
    await page.getByRole('button', { name: 'Grid options' }).click();
    const panel = page.getByRole('dialog', { name: 'Grid options' });
    await page.getByRole('textbox', { name: 'Search grid options' }).fill('row');
    await expect.element(panel.getByRole('textbox', { name: 'rowHeight' })).toBeVisible();
    await expect.element(panel).toMatchScreenshot(`options-panel-${scheme}`);

    await page.getByRole('textbox', { name: 'Search grid options' }).fill('tooltipTrigger');
    await page.getByRole('combobox', { name: 'tooltipTrigger' }).click();
    await page.getByRole('option', { name: 'focus' }).click();
    await expect.element(page.getByRole('alertdialog', { name: 'Rebuild the grid?' })).toBeVisible();
    await expect.element(panel).toMatchScreenshot(`options-rebuild-${scheme}`);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Close' }).click();

    await userEvent.click(page.getByRole('gridcell').first());
    await userEvent.keyboard('{Control>}k{/Control}');
    await userEvent.keyboard('{Meta>}k{/Meta}');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await page.getByRole('combobox', { name: 'Search actions' }).fill('row');
    await expect.element(palette.getByRole('option').first()).toBeVisible();
    await expect.element(palette).toMatchScreenshot(`palette-${scheme}`);
  });
  it('draws live cues: pills, bars, corner marks, sparklines and heat, in compact rows', async () => {
    const api = await show(scheme, cuesSeed(scheme));
    // Three moves for the first rows' prices, so each draws a line.
    for (const step of [1.01, 0.99, 1.02]) {
      const update: Order[] = [];
      api.forEachNode((n) => n.data && n.rowIndex! < 6 && update.push({ ...n.data, price: Math.round(n.data.price * step * 100) / 100 }));
      api.applyTransaction({ update });
    }
    await expect.element(page.getByRole('gridcell', { name: 'BUY' }).first()).toBeVisible();
    await expect.element(page.getByRole('treegrid').or(page.getByRole('grid')).first()).toMatchScreenshot(`cues-${scheme}`);
  });
});
