import type { GridApi } from 'ag-grid-community';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { DataGrid, type ColumnInspectorProps, type StudioModule } from '../src';

interface Row {
  id: number;
  price: number;
}

afterEach(cleanup);

/** A stand-in studio: shows which column it was opened on, and edits through the controller. */
let last: ColumnInspectorProps | null = null;
const studio = async (): Promise<StudioModule> => ({
  ColumnInspector: (props) => {
    last = props;
    return <aside aria-label={`Customize ${props.columns.find((c) => c.id === props.colId)?.name}`} />;
  },
});

async function boot() {
  let api!: GridApi<Row>;
  render(
    <div style={{ height: 300 }}>
      <DataGrid<Row>
        studio={studio}
        gridOptions={{ rowData: [{ id: 1, price: -5 }], columnDefs: [{ field: 'price', headerName: 'Price', cellDataType: 'number' }] }}
        onGridReady={(a) => (api = a)}
      />
    </div>,
  );
  await waitFor(() => expect(api).toBeTruthy());
  return () => api;
}

describe('Grid Studio', () => {
  it('opens the inspector from the toolbar, lazily, on the first column', async () => {
    await boot();
    fireEvent.click(screen.getByRole('button', { name: /Customize/ }));
    expect(await screen.findByRole('complementary', { name: 'Customize Price' })).toBeTruthy();
    expect(last?.columns).toEqual([{ id: 'price', name: 'Price', type: 'number', hidden: false, pinned: null, width: 200 }]);
  });

  it('adds Customize column… to the column menu', async () => {
    const api = await boot();
    const getItems = api().getGridOption('getMainMenuItems')!;
    const column = api().getColumn('price')!;
    const items = getItems({ column, defaultItems: ['autoSizeThis'] } as never);
    const item = items.at(-1) as { name: string; action: () => void };
    expect(item.name).toBe('Customize column…');
    act(() => item.action());
    expect(await screen.findByRole('complementary', { name: 'Customize Price' })).toBeTruthy();
  });

  it('applies header labels and cell parts from the layout, and keeps the column’s own name', async () => {
    const api = await boot();
    fireEvent.click(screen.getByRole('button', { name: /Customize/ }));
    await screen.findByRole('complementary');
    act(() => void last!.controller.apply({ op: 'header.update', columns: ['price'], patch: { label: 'Px', icon: { name: 'dollar', position: 'before' } } }));
    act(() => void last!.controller.apply({ op: 'cells.setParts', columns: ['price'], parts: ['value', 'bar'] }));
    await waitFor(() => expect(api().getColumnDef('price')?.headerName).toBe('Px'));
    expect(String((api().getColumnDef('price')?.headerComponentParams as { template: string }).template)).toContain('wt-dg-hdr-icon');
    expect(last!.columns[0]!.name).toBe('Price');
    act(() => void last!.controller.undo());
    act(() => void last!.controller.undo());
    await waitFor(() => expect(api().getColumnDef('price')?.headerName).toBe('Price'));
    expect(api().getColumnDef('price')?.cellRenderer).toBeUndefined();
  });
});
