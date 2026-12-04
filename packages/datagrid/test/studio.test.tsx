import type { ColDef, GridApi } from 'ag-grid-community';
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

async function boot(columnDefs: ColDef<Row>[] = [{ field: 'price', headerName: 'Price', cellDataType: 'number' }]) {
  let api!: GridApi<Row>;
  render(
    <div style={{ height: 300 }}>
      <DataGrid<Row>
        studio={studio}
        gridOptions={{ rowData: [{ id: 1, price: -5 }], columnDefs }}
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

  it('adds Customize column…, Add calculated column…, Rules… and Alerts… to the column menu', async () => {
    const api = await boot();
    const getItems = api().getGridOption('getMainMenuItems')!;
    const column = api().getColumn('price')!;
    const items = (getItems({ api: api(), column, defaultItems: ['autoSizeThis'] } as never) as { name: string; action: () => void }[]).slice(-4);
    expect(items.map((i) => i.name)).toEqual(['Customize column…', 'Add calculated column…', 'Rules…', 'Alerts…']);
    act(() => items[0]!.action());
    expect(await screen.findByRole('complementary', { name: 'Customize Price' })).toBeTruthy();
    act(() => items[1]!.action());
    expect(last?.request).toEqual({ section: 'calculated', after: 'price' });
    act(() => items[2]!.action());
    expect(last?.request).toEqual({ section: 'rules' });
    expect(last?.expressions).toBeTruthy();
    act(() => items[3]!.action());
    expect(last?.request).toEqual({ section: 'alerts' });
    expect(last?.alerts).toBeTruthy();
  });

  it('groups selected columns from the format toolbar and the column menu; dragging still only moves', async () => {
    const api = await boot([{ field: 'id', headerName: 'Id' }, { field: 'price', headerName: 'Price' }]);
    type Item = { name: string; action: () => void };
    const menu = (colId: string) =>
      (api().getGridOption('getMainMenuItems')!({ api: api(), column: api().getColumn(colId)!, defaultItems: [] } as never) as (Item | string)[])
        .filter((i): i is Item => typeof i === 'object');
    const names = (colId: string) => menu(colId).map((i) => i.name);
    const group = screen.getByRole('button', { name: 'Group' }) as HTMLButtonElement;

    // One column: the menu offers the column list, ready to pick more.
    expect(group.disabled).toBe(true);
    expect(names('price')).toEqual(['Group columns…', 'Customize column…', 'Add calculated column…', 'Rules…', 'Alerts…']);
    act(() => menu('price')[0]!.action());
    await screen.findByRole('complementary');
    expect(last?.request).toEqual({ list: true, pick: ['price'] });

    // Cells across both columns: the toolbar groups them and opens the group.
    act(() => void api().addCellRange({ rowStartIndex: 0, rowEndIndex: 0, columns: ['id', 'price'] }));
    await waitFor(() => expect(group.disabled).toBe(false));
    expect(group.title).toBe('Group Id and Price under one header');
    expect(names('id')[0]).toBe('Group 2 selected columns');
    fireEvent.click(group);
    expect(last?.controller.layout.groups).toEqual({ 'group-1': { label: 'Group 1', columns: ['id', 'price'] } });
    expect(last?.request).toEqual({ group: 'group-1' });

    // Already a group: nothing to group, but it can be customized or ungrouped.
    await waitFor(() => expect(group.disabled).toBe(true));
    expect(names('id')).toEqual(['Group columns…', 'Customize group “Group 1”…', 'Ungroup “Group 1”', 'Customize column…', 'Add calculated column…', 'Rules…', 'Alerts…']);
    act(() => menu('id')[2]!.action());
    expect(last?.controller.layout.groups).toBeUndefined();

    // Moving a column (what dragging one onto another does) never groups.
    act(() => api().moveColumns(['price'], 0));
    expect(last?.controller.layout.groups).toBeUndefined();
    expect(api().getColumnDefs()!.every((d) => !('children' in d))).toBe(true);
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
