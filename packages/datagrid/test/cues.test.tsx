import type { GridApi } from 'ag-grid-community';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { LayoutController, Op } from '@widgetstools/grid-config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DataGrid, type StudioModule } from '../src';

interface Row {
  id: string;
  side: string;
  qty: number;
  filled: number;
  price: number;
}
afterEach(cleanup);

let controller: LayoutController | null = null;
const studio = async (): Promise<StudioModule> => ({
  ColumnInspector: (props) => {
    controller = props.controller;
    return <aside aria-label="Studio" />;
  },
});

/** A grid with two orders, and its layout controller from the studio. */
async function boot() {
  let api: GridApi<Row> | null = null;
  render(
    <div style={{ height: 300 }}>
      <DataGrid<Row>
        studio={studio}
        gridOptions={{
          rowData: [
            { id: 'a', side: 'BUY', qty: 100, filled: 50, price: 10 },
            { id: 'b', side: 'SELL', qty: 4000, filled: 1000, price: 20 },
          ],
          columnDefs: [{ field: 'id' }, { field: 'side' }, { field: 'qty', cellDataType: 'number' }, { field: 'filled', cellDataType: 'number' }, { field: 'price', cellDataType: 'number' }],
          getRowId: (p) => p.data.id,
        }}
        onGridReady={(a) => (api = a)}
      />
    </div>,
  );
  await waitFor(() => expect(api).not.toBeNull());
  fireEvent.click(screen.getByRole('button', { name: /Customize/ }));
  await screen.findByRole('complementary', { name: 'Studio' });
  const grid = api!;
  const apply = (...ops: Op[]) => act(() => void ops.forEach((op) => controller!.apply(op)));
  const update = (row: Partial<Row> & { id: string }) => act(() => void grid.applyTransaction({ update: [{ ...grid.getRowNode(row.id)!.data!, ...row }] }));
  const cell = (id: string, col: string) => document.querySelector<HTMLElement>(`.ag-row[row-id="${id}"] .ag-cell[col-id="${col}"]`)!;
  return { api: grid, apply, update, cell };
}

describe('live cues', () => {
  it('flashes a changed cell green when it went up and red when down', async () => {
    const g = await boot();
    g.apply({ op: 'cells.update', columns: ['price'], patch: { flash: 'tick' } });
    expect(g.api.getColumnDef('price')?.enableCellChangeFlash).toBe(true);
    g.update({ id: 'a', price: 11 });
    await waitFor(() => expect(g.cell('a', 'price').classList.contains('wt-dg-up')).toBe(true));
    g.update({ id: 'a', price: 9 });
    await waitFor(() => expect(g.cell('a', 'price').classList.contains('wt-dg-down')).toBe(true));
    expect(g.cell('a', 'price').classList.contains('wt-dg-up')).toBe(false);
    g.apply({ op: 'cells.update', columns: ['price'], patch: { flash: null } });
    await waitFor(() => expect(g.api.getColumnDef('price')?.enableCellChangeFlash).toBeFalsy());
  });

  it('draws pills by value, a sparkline of recent values, a heat tint and a bar against another column', async () => {
    const g = await boot();
    g.apply(
      { op: 'cells.setParts', columns: ['side'], parts: ['pill'] },
      { op: 'cells.update', columns: ['side'], patch: { pills: { BUY: 'green' } } },
      { op: 'cells.setParts', columns: ['price'], parts: ['value', 'spark', 'heat'] },
      { op: 'cells.setParts', columns: ['filled'], parts: ['value', 'bar'] },
      { op: 'cells.update', columns: ['filled'], patch: { barOf: 'qty' } },
    );
    await waitFor(() => expect(g.cell('a', 'side').querySelector('.wt-dg-part-pill')).not.toBeNull());
    const pill = (id: string) => g.cell(id, 'side').querySelector<HTMLElement>('.wt-dg-part-pill')!;
    expect(pill('a').textContent).toBe('BUY');
    expect(pill('a').style.getPropertyValue('--wt-dg-pill')).toBe('green');
    expect(pill('b').style.getPropertyValue('--wt-dg-pill')).toBe('');

    // History starts with the first change after the sparkline is switched on.
    for (const price of [12, 15, 14]) g.update({ id: 'a', price });
    await waitFor(() => expect(g.cell('a', 'price').querySelector('polyline')?.getAttribute('points')?.split(' ')).toHaveLength(3));
    expect(g.cell('a', 'price').querySelector('svg')!.dataset.sign).toBe('-1');
    const heat = (id: string) => g.cell(id, 'price').querySelector<HTMLElement>('.wt-dg-part-heat')!.style.getPropertyValue('--wt-dg-heat');
    expect(heat('b')).toBe('1');
    // The column's largest value follows the rows: once b drops, a holds it.
    g.update({ id: 'b', price: 5 });
    g.update({ id: 'a', price: 10 });
    await waitFor(() => expect(heat('a')).toBe('1'));

    // Filled against Qty: 50 of 100 and 1000 of 4000.
    const bar = (id: string) => g.cell(id, 'filled').querySelector<HTMLElement>('.wt-dg-part-bar > span')!.style.width;
    expect([bar('a'), bar('b')]).toEqual(['50%', '25%']);
  });

  it('flashes a rule’s cells only when a row starts to match, and marks a corner', async () => {
    const g = await boot();
    const flash = vi.spyOn(g.api, 'flashCells');
    g.apply({ op: 'rule.add', rule: { id: 'big', name: 'Big', target: 'cells', columns: ['qty'], when: '[Qty] > 1000', style: {}, flash: true, mark: 'orange' } });
    // Row b already matches: no flash for it.
    expect(flash).not.toHaveBeenCalled();
    g.update({ id: 'a', qty: 2000 });
    expect(flash).toHaveBeenCalledTimes(1);
    expect(flash.mock.calls[0]![0]).toMatchObject({ columns: ['qty'] });
    expect(flash.mock.calls[0]![0]!.rowNodes!.map((n) => n.id)).toEqual(['a']);
    g.update({ id: 'a', qty: 3000 });
    expect(flash).toHaveBeenCalledTimes(1);
    const sheet = [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n');
    expect(sheet).toContain('.ag-cell.wt-rule-big { background-image: linear-gradient(225deg, orange 0 5px, transparent 5px) !important; }');
  });

  it('writes a matching rule’s number format over the column’s, and follows the row in and out', async () => {
    const g = await boot();
    g.apply(
      { op: 'format.update', columns: ['price'], patch: { decimals: 2 } },
      { op: 'rule.add', rule: { id: 'big', name: 'Big', target: 'cells', columns: ['price'], when: '[Qty] > 1000', style: {} } },
      { op: 'rule.update', id: 'big', patch: { format: { decimals: 0, prefix: '~' } } },
    );
    await waitFor(() => expect(g.cell('b', 'price').textContent).toBe('~20'));
    expect(g.cell('a', 'price').textContent).toBe('10.00');
    // Qty moves the rows in and out of the rule; the price itself doesn't change.
    g.update({ id: 'a', qty: 2000 });
    g.update({ id: 'b', qty: 10 });
    await waitFor(() => expect(g.cell('a', 'price').textContent).toBe('~10'));
    expect(g.cell('b', 'price').textContent).toBe('20.00');
    g.apply({ op: 'rule.update', id: 'big', patch: { format: null } });
    await waitFor(() => expect(g.cell('a', 'price').textContent).toBe('10.00'));
    // A column with no number format of its own gets one from the rule alone.
    g.apply({ op: 'rule.add', rule: { id: 'k', name: 'K', target: 'cells', columns: ['filled'], when: '[Filled] >= 1000', style: {}, format: { scale: 'K', suffix: ' k' } } });
    await waitFor(() => expect(g.cell('b', 'filled').textContent).toMatch(/^1(\.0+)?K k$/));
    expect(g.cell('a', 'filled').textContent).toBe('50');
  });

  it('writes density and light and dark colors to a stylesheet for this grid', async () => {
    const g = await boot();
    const reset = vi.spyOn(g.api, 'resetRowHeights');
    g.apply({ op: 'theme.update', patch: { density: 'compact', colors: { tickUp: { light: 'green', dark: 'lime' } } } });
    const root = document.querySelector<HTMLElement>('.wt-datagrid')!;
    const sheet = document.querySelector(`style[data-wt-theme="${root.dataset.wtTheme}"]`)!.textContent!;
    expect(sheet).toContain('[class*="ag-theme-params-"] { --ag-font-size: 11px;');
    expect(g.api.getGridOption('rowHeight')).toBe(24);
    expect(g.api.getGridOption('headerHeight')).toBe(28);
    expect(sheet).toContain('--wt-dg-up: green;');
    expect(sheet).toMatch(/html\.dark .*\.dark\) \[class\*="ag-theme-params-"\] \{ --wt-dg-up: lime; \}/);
    expect(reset).toHaveBeenCalled();
    g.apply({ op: 'theme.update', patch: { density: null, colors: { tickUp: null } } });
    expect(document.querySelector(`style[data-wt-theme="${root.dataset.wtTheme}"]`)!.textContent).toBe('');
    // The app's own heights come back: here, none.
    expect(g.api.getGridOption('rowHeight')).toBeUndefined();
    expect(g.api.getGridOption('headerHeight')).toBeUndefined();
  });
});
