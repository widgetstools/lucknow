import type { GridApi } from 'ag-grid-community';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { LayoutController } from '@widgetstools/grid-config';
import { afterEach, describe, expect, it } from 'vitest';

import { DataGrid, type CommandPaletteProps, type StudioModule } from '../src';

interface Row {
  id: string;
  qty: number;
}
afterEach(cleanup);

let controller: LayoutController | null = null;
let palette: CommandPaletteProps | null = null;
const studio = async (): Promise<StudioModule> => ({
  ColumnInspector: (props) => {
    controller = props.controller;
    return <aside aria-label="Studio" data-request={JSON.stringify(props.request)} />;
  },
  CommandPalette: (props) => {
    palette = props;
    return <div role="dialog" aria-label="Command palette" />;
  },
});

/** A grid, and its layout controller from the studio. */
async function boot() {
  const apis: GridApi<Row>[] = [];
  render(
    <div style={{ height: 300 }}>
      <DataGrid<Row>
        studio={studio}
        gridOptions={{
          rowData: [
            { id: 'a', qty: 100 },
            { id: 'b', qty: 5000 },
          ],
          columnDefs: [{ field: 'id' }, { field: 'qty', headerName: 'Qty', cellDataType: 'number' }],
          getRowId: (p) => p.data.id,
          rowHeight: 30,
        }}
        onGridReady={(a) => apis.push(a)}
      />
    </div>,
  );
  await waitFor(() => expect(apis).toHaveLength(1));
  fireEvent.click(screen.getByRole('button', { name: /Customize/ }));
  await screen.findByRole('complementary', { name: 'Studio' });
  return { apis, api: () => apis.at(-1)!, layout: controller! };
}

describe('grid options from the layout', () => {
  it('sets an option at once, and puts the app’s value back when cleared', async () => {
    const g = await boot();
    act(() => void g.layout.apply({ op: 'options.set', name: 'rowHeight', value: 40 }));
    expect(g.api().getGridOption('rowHeight')).toBe(40);
    expect(g.api().getRowNode('a')!.rowHeight).toBe(40);
    act(() => void g.layout.apply({ op: 'options.reset', names: ['rowHeight'] }));
    expect(g.api().getGridOption('rowHeight')).toBe(30);
    expect(g.apis).toHaveLength(1);
  });

  it('sizes rows by an expression', async () => {
    const g = await boot();
    act(() => void g.layout.apply({ op: 'options.set', name: 'getRowHeight', value: 'IF([Qty] > 3000, 48, 30)' }));
    expect([g.api().getRowNode('a')!.rowHeight, g.api().getRowNode('b')!.rowHeight]).toEqual([30, 48]);
  });

  it('makes the grid again for an option it only reads at creation, keeping rows and state', async () => {
    const g = await boot();
    act(() => {
      g.api().applyTransaction({ add: [{ id: 'c', qty: 7 }] });
      g.api().applyColumnState({ state: [{ colId: 'qty', sort: 'desc' }] });
    });
    act(() => void g.layout.apply({ op: 'options.set', name: 'tooltipTrigger', value: 'focus' }));
    await waitFor(() => expect(g.apis).toHaveLength(2));
    const api = g.api();
    expect(api.getGridOption('tooltipTrigger')).toBe('focus');
    expect(api.getDisplayedRowCount()).toBe(3);
    expect(api.getColumnState().find((c) => c.colId === 'qty')?.sort).toBe('desc');
    // Undo makes it again, without the option.
    act(() => void g.layout.undo());
    await waitFor(() => expect(g.apis).toHaveLength(3));
    expect(g.api().getGridOption('tooltipTrigger')).toBe('hover');
  });
});

describe('grid options button', () => {
  it('opens the studio at the grid options, with no column to start from', async () => {
    await boot();
    fireEvent.click(screen.getByRole('button', { name: 'Grid options' }));
    expect(screen.getByRole('complementary', { name: 'Studio' }).dataset.request).toBe('{"section":"options"}');
    fireEvent.click(screen.getByRole('button', { name: /Customize/ }));
    expect(screen.getByRole('complementary', { name: 'Studio' }).dataset.request).toBe('{}');
  });
});

describe('command palette', () => {
  it('opens on ⌘K or Ctrl+K in the grid, with the grid’s actions, and opens the studio where asked', async () => {
    const g = await boot();
    const cell = document.querySelector<HTMLElement>('.ag-cell[col-id="qty"]')!;
    act(() => g.api().setFocusedCell(0, 'qty'));
    fireEvent.keyDown(cell, { key: 'k', metaKey: true, ctrlKey: true });
    await screen.findByRole('dialog', { name: 'Command palette' });
    expect(palette!.colId).toBe('qty');
    expect(palette!.panels).toEqual({ rules: true, alerts: true, options: true });
    expect(palette!.actions.map((a) => a.id)).toEqual(expect.arrayContaining(['autosize', 'fit', 'reset', 'editing', 'csv']));

    // Turning editing on from the palette shows in the edit toolbar.
    expect(screen.getByRole('button', { name: 'Editing off' })).toBeTruthy();
    act(() => palette!.actions.find((a) => a.id === 'editing')!.run());
    expect(g.api().getGridOption('defaultColDef')?.editable).toBe(true);
    expect(screen.getByRole('button', { name: 'Editing on' })).toBeTruthy();

    act(() => {
      palette!.onClose();
      palette!.onOpen('qty', { section: 'options', item: 'rowHeight' });
    });
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull();
    expect(screen.getByRole('complementary', { name: 'Studio' }).dataset.request).toBe('{"section":"options","item":"rowHeight"}');
  });
});
