import type { GridApi } from 'ag-grid-community';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DataGrid, ToolbarButton, useDataGrid, type DataGridProps } from '../src';

interface Row {
  id: number;
  name: string;
  price: number;
}

const rows: Row[] = [
  { id: 1, name: 'Apple', price: 228.5 },
  { id: 2, name: 'Microsoft', price: 415.25 },
  { id: 3, name: 'Nvidia', price: 131.4 },
];
const columns = [{ field: 'name' as const }, { field: 'price' as const }];

const toolbarIds = (container: HTMLElement) =>
  [...container.querySelectorAll('.wt-dg-head > [role="toolbar"]')].map((el) => el.getAttribute('data-toolbar'));

const nextFrame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));

const gridOptions = (): DataGridProps<Row>['gridOptions'] => ({
  rowData: rows,
  columnDefs: columns,
  getRowId: (p) => String(p.data.id),
});

async function renderGrid(props: Partial<DataGridProps<Row>> = {}) {
  let api!: GridApi<Row>;
  const onRender = vi.fn();
  const ui = (extra: Partial<DataGridProps<Row>> = {}) => (
    <div style={{ height: 400 }}>
      <Profiler id="grid" onRender={onRender}>
        <DataGrid<Row> gridOptions={gridOptions()} onGridReady={(a) => (api = a)} {...props} {...extra} />
      </Profiler>
    </div>
  );
  const result = render(ui());
  await waitFor(() => expect(api).toBeTruthy());
  await nextFrame();
  return { ...result, api: () => api, onRender, rerenderWith: (extra: Partial<DataGridProps<Row>>) => result.rerender(ui(extra)) };
}

afterEach(cleanup);

describe('DataGrid', () => {
  it('shows the four built-in toolbars above the grid by default', async () => {
    const { container } = await renderGrid({ title: 'Orders' });
    expect(toolbarIds(container)).toEqual(['main', 'format', 'quickFilter', 'edit']);
    expect(screen.getByText('Orders')).toBeTruthy();
    expect(screen.getByText('3 rows', { selector: '.wt-dg-badge' })).toBeTruthy();
    expect(container.querySelector('.wt-dg-grid .ag-root-wrapper')).toBeTruthy();
  });

  it('hides toolbars set to false', async () => {
    const { container } = await renderGrid({ toolbars: { format: false, edit: false } });
    expect(toolbarIds(container)).toEqual(['main', 'quickFilter']);
  });

  it('renders children as a fifth, custom toolbar that can reach the grid API', async () => {
    function RowCount() {
      const { api } = useDataGrid<Row>();
      return <ToolbarButton label={`Rows: ${api?.getDisplayedRowCount() ?? '-'}`} />;
    }
    const { container, rerenderWith } = await renderGrid({ children: <RowCount />, customToolbarLabel: 'Mine' });
    expect(toolbarIds(container)).toEqual(['main', 'format', 'quickFilter', 'edit', 'custom']);
    expect(screen.getByRole('toolbar', { name: 'Mine' })).toBeTruthy();
    expect(screen.getByText('Rows: 3')).toBeTruthy();

    rerenderWith({ toolbars: { custom: false } });
    expect(toolbarIds(container)).not.toContain('custom');
  });

  it('opens a bubble of toolbar switches from the pill on the top edge', async () => {
    const onToolbarsChange = vi.fn();
    const { container } = await renderGrid({ onToolbarsChange });
    const pill = screen.getByRole('button', { name: 'Show or hide toolbars' });
    expect(pill.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(pill);
    expect(pill.getAttribute('aria-expanded')).toBe('true');

    const bubble = screen.getByRole('group', { name: 'Toolbars' });
    // No children, so no custom toolbar to switch.
    expect([...bubble.querySelectorAll('[role="switch"]')].map((el) => el.textContent)).toEqual(['Main', 'Format', 'Filter', 'Edit']);
    const format = screen.getByRole('switch', { name: 'Format' });
    expect(format.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(format);
    expect(toolbarIds(container)).toEqual(['main', 'quickFilter', 'edit']);
    expect(format.getAttribute('aria-checked')).toBe('false');
    expect(onToolbarsChange).toHaveBeenCalledWith({ main: true, format: false, quickFilter: true, edit: true, custom: true });

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Toolbars' })).toBeNull();
    expect(document.activeElement).toBe(pill);

    fireEvent.click(pill);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('group', { name: 'Toolbars' })).toBeNull();
  });

  it('can leave out the switcher, and the toolbars prop resets what it changed', async () => {
    const { container, rerenderWith } = await renderGrid({ toolbarSwitcher: false });
    expect(screen.queryByRole('button', { name: 'Show or hide toolbars' })).toBeNull();

    rerenderWith({ toolbarSwitcher: true });
    fireEvent.click(screen.getByRole('button', { name: 'Show or hide toolbars' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Edit' }));
    expect(toolbarIds(container)).toEqual(['main', 'format', 'quickFilter']);

    rerenderWith({ toolbarSwitcher: true, toolbars: { main: false } });
    expect(toolbarIds(container)).toEqual(['format', 'quickFilter', 'edit']);
  });

  it('leaves out the head entirely when every toolbar is hidden', async () => {
    const { container } = await renderGrid({
      toolbars: { main: false, format: false, quickFilter: false, edit: false },
    });
    expect(container.querySelector('.wt-dg-head')).toBeNull();
    expect(container.querySelector('.wt-dg-body .wt-dg-grid')).toBeTruthy();
  });

  it('filters rows from the quick filter box without rendering on each keystroke', async () => {
    const { api } = await renderGrid();
    const input = screen.getByPlaceholderText<HTMLInputElement>('Filter all columns…');
    fireEvent.change(input, { target: { value: 'micro' } });
    await waitFor(() => expect(api().getDisplayedRowCount()).toBe(1));
    await waitFor(() => expect(screen.getByText('1 of 3 rows')).toBeTruthy());

    // The grid owns the text: setting it through the API updates the box.
    act(() => api().setGridOption('quickFilterText', 'apple'));
    await waitFor(() => expect(input.value).toBe('apple'));
  });

  it('adds a row and deletes the selected rows', async () => {
    const newRow = vi.fn(() => ({ id: 99, name: 'New', price: 0 }));
    const { api } = await renderGrid({ newRow });
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    expect(newRow).toHaveBeenCalledOnce();
    expect(api().getDisplayedRowCount()).toBe(4);
    expect(api().getDisplayedRowAtIndex(0)?.data?.name).toBe('New');

    act(() => {
      api().getRowNode('1')?.setSelected(true);
      api().getRowNode('2')?.setSelected(true);
    });
    const del = await screen.findByRole('button', { name: 'Delete (2)' });
    fireEvent.click(del);
    expect(api().getDisplayedRowCount()).toBe(2);
  });

  it('turns editing on through defaultColDef', async () => {
    const { api } = await renderGrid();
    fireEvent.click(screen.getByRole('button', { name: 'Editing off' }));
    expect(api().getGridOption('defaultColDef')?.editable).toBe(true);
    expect(screen.getByRole('button', { name: 'Editing on' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('is created once and driven only through its API: props never reach the grid', async () => {
    const { api, rerenderWith, unmount } = await renderGrid();
    const first = api();
    // New gridOptions on a re-render are ignored, not pushed into the grid.
    rerenderWith({ gridOptions: { rowData: rows.slice(0, 1), columnDefs: columns } });
    expect(api()).toBe(first);
    expect(first.getDisplayedRowCount()).toBe(3);

    act(() => first.applyTransaction({ remove: [rows[0]] }));
    await nextFrame();
    expect(screen.getByText('2 rows', { selector: '.wt-dg-badge' })).toBeTruthy();

    unmount();
    expect(first.isDestroyed()).toBe(true);
  });

  it('does not render React for cell updates that change nothing the toolbars show', async () => {
    const { api, onRender } = await renderGrid();
    onRender.mockClear();
    for (let i = 0; i < 20; i++) {
      act(() => api().applyTransaction({ update: [{ ...rows[i % 3], price: 100 + i }] }));
    }
    await nextFrame();
    expect(api().getRowNode('2')?.data?.price).toBe(119);
    expect(onRender).not.toHaveBeenCalled();
  });

  it('applies column formats through the column definitions, then a one-column refresh', async () => {
    const { api } = await renderGrid();
    // Focus a price cell, then use the format toolbar: Bold, then two more decimal places.
    act(() => api().setFocusedCell(0, 'price'));
    await nextFrame();
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(cellStyle(api(), 'price').fontWeight).toBe('700');
    await waitFor(() => expect(cellEl('price').style.fontWeight).toBe('700'));

    fireEvent.click(screen.getByRole('button', { name: 'More decimal places' }));
    fireEvent.click(screen.getByRole('button', { name: 'More decimal places' }));
    await nextFrame();
    const node = api().getDisplayedRowAtIndex(0)!;
    expect(api().getCellValue({ rowNode: node, colKey: 'price', useFormatter: true })).toBe(formatted(228.5, 3));
    // Columns replaced through the API keep the number format.
    // (AG Grid announces new columns asynchronously, hence the wait.)
    act(() => api().setGridOption('columnDefs', columns));
    await waitFor(() =>
      expect(api().getCellValue({ rowNode: node, colKey: 'price', useFormatter: true })).toBe(formatted(228.5, 3)),
    );
  });

  it('formats every column of the selected cells, and headers separately', async () => {
    const { api } = await renderGrid();
    act(() => {
      api().setFocusedCell(0, 'name');
      api().addCellRange({ rowStartIndex: 0, rowEndIndex: 1, columnStart: 'name', columnEnd: 'price' });
    });
    await nextFrame();
    expect(screen.getByLabelText('Selected columns').textContent).toBe('2');

    fireEvent.click(screen.getByRole('button', { name: 'Underline' }));
    expect(cellStyle(api(), 'name').textDecoration).toBe('underline');
    expect(cellStyle(api(), 'price').textDecoration).toBe('underline');

    // Switch to the header and pick a fill color from the menu.
    fireEvent.click(screen.getByRole('button', { name: 'Cells' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fill color' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Accent/ }));
    expect((api().getColumnDef('price')!.headerStyle as Record<string, string>).backgroundColor).toMatch(/^color-mix/);
    expect(cellStyle(api(), 'price').backgroundColor).toBe('');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('applies templates, sign colors and the format painter', async () => {
    const { api } = await renderGrid();
    act(() => api().setFocusedCell(0, 'price'));
    await nextFrame();
    fireEvent.click(screen.getByRole('button', { name: 'Templates' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^P&L/ }));
    const node = api().getDisplayedRowAtIndex(0)!;
    await waitFor(() => expect(api().getCellValue({ rowNode: node, colKey: 'price', useFormatter: true })).toBe((228.5).toLocaleString(undefined, { minimumFractionDigits: 2 })));
    expect(screen.getByRole('button', { name: 'Color by sign' }).getAttribute('aria-pressed')).toBe('true');
    const style = api().getColumnDef('price')!.cellStyle as (p: { value: unknown }) => Record<string, string>;
    expect(style({ value: 5 }).color).toBe('var(--positive, #16a34a)');
    expect(style({ value: -5 }).color).toBe('var(--negative, #dc2626)');

    // Pick up the price format and paint it onto the name column.
    fireEvent.click(screen.getByRole('button', { name: 'Format painter' }));
    act(() => api().setFocusedCell(0, 'name'));
    await nextFrame();
    expect(screen.getByRole('button', { name: 'Format painter' }).getAttribute('aria-pressed')).not.toBe('true');
    expect(screen.getByRole('button', { name: 'Align right' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('stacks templates, saves one from a column, and writes dates', async () => {
    const { api } = await renderGrid();
    act(() => api().setFocusedCell(0, 'price'));
    await nextFrame();
    const open = () => fireEvent.click(screen.getByRole('button', { name: 'Templates' }));
    open();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Price/ }));
    open();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Highlight/ }));
    open();
    expect(screen.getByRole('menuitemradio', { name: /^Price/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('menuitemradio', { name: /^Highlight/ }).getAttribute('aria-checked')).toBe('true');
    // Saved from what the column shows: both templates together.
    fireEvent.change(screen.getByRole('textbox', { name: 'New template name' }), { target: { value: 'House price' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    open();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Highlight/ }));
    expect(cellStyle(api(), 'price').fontWeight).toBe('');
    open();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'House price' }));
    expect(cellStyle(api(), 'price').fontWeight).toBe('700');

    // A date format on a text column of times.
    act(() => api().setFocusedCell(0, 'name'));
    await nextFrame();
    fireEvent.click(screen.getByRole('button', { name: /^Number format/ }));
    expect(screen.queryByRole('menuitemradio', { name: /^Currency/ })).toBeNull();
    fireEvent.click(screen.getAllByRole('menuitemradio', { name: /^ISO/ })[0]!);
    expect(screen.getByRole('button', { name: /^Number format/ }).getAttribute('title')).toBe('Number format: Date ISO');
  });

  it('undoes and redoes format changes from the toolbar, by button and by key', async () => {
    const { api, container } = await renderGrid();
    act(() => api().setFocusedCell(0, 'price'));
    await nextFrame();
    const weight = () => cellStyle(api(), 'price').fontWeight ?? '';
    const undo = screen.getByRole('button', { name: 'Undo format change' });
    expect(undo).toHaveProperty('disabled', true);

    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(undo.getAttribute('title')).toMatch(/^Undo “Price: bold” \(/);
    fireEvent.click(undo);
    expect(weight()).toBe('');
    await waitFor(() => expect(cellEl('price').style.fontWeight).toBe(''));
    expect(screen.getByRole('button', { name: 'Bold' }).getAttribute('aria-pressed')).toBe('false');

    // Redo with the keyboard while the toolbar has focus.
    const toolbar = container.querySelector('[data-toolbar="format"]')!;
    fireEvent.keyDown(toolbar, { key: 'z', metaKey: true, shiftKey: true });
    expect(weight()).toBe('700');

    // A bulk change offers its own undo.
    fireEvent.click(screen.getByRole('button', { name: 'More formatting' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear all formats' }));
    expect(weight()).toBe('');
    expect(screen.getByRole('status').textContent).toContain('All column formats cleared');
    fireEvent.click(screen.getByRole('button', { name: /^Undo ⌘Z|^Undo Ctrl\+Z/ }));
    expect(weight()).toBe('700');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('applies the color scheme to the root element', async () => {
    const { container } = await renderGrid({ colorScheme: 'dark' });
    const root = container.querySelector('.wt-datagrid')!;
    expect(root.classList.contains('ag-theme-mode')).toBe(true);
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.getAttribute('data-ag-theme-mode')).toBe('dark');
  });
});

/** The column's cell style, as its definition gives it to the grid. */
const cellStyle = (api: GridApi, colId: string) => (api.getColumnDef(colId)?.cellStyle ?? {}) as Record<string, string>;
const cellEl = (colId: string) => document.querySelector<HTMLElement>(`.ag-cell[col-id="${colId}"]`)!;

const formatted = (n: number, decimals: number) =>
  new Intl.NumberFormat(undefined, { useGrouping: false, minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
