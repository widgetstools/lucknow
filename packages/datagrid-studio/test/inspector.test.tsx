import { LayoutController } from '@widgetstools/grid-config';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ColumnInspector } from '../src';

afterEach(cleanup);

function setup(type: 'number' | 'text' = 'number') {
  const controller = new LayoutController();
  const onClose = vi.fn();
  render(
    <ColumnInspector
      controller={controller}
      columns={[{ id: 'price', name: 'Price', type }]}
      colId="price"
      onColumnChange={() => {}}
      onClose={onClose}
    />,
  );
  return { controller, onClose, column: () => controller.layout.columns.price };
}

const tab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });
const menu = (name: string, item: string) => {
  fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};

describe('ColumnInspector', () => {
  it('opens as a sheet named after the column, on the Cells tab', () => {
    setup();
    expect(screen.getByRole('dialog', { name: 'Customize Price' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Cells' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('No unsaved changes')).toBeTruthy();
  });

  it('sets the header label on Enter as one undoable change, and marks the row as changed', () => {
    const { controller, column } = setup();
    tab('Header');
    const input = screen.getByRole('textbox', { name: 'Text' });
    fireEvent.change(input, { target: { value: 'Px' } });
    expect(column()).toBeUndefined();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(column()?.header).toEqual({ label: 'Px' });
    expect(screen.getByRole('button', { name: 'Reset text' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1 unsaved change' })).toBeTruthy();

    const bold = screen.getByRole('radio', { name: 'Bold' });
    fireEvent.click(bold);
    expect(column()?.format?.header).toEqual({ bold: true });
    fireEvent.keyDown(bold, { key: 'z', metaKey: true, ctrlKey: true });
    expect(column()?.format).toBeUndefined();
    expect(controller.canUndo).toBe(true);
  });

  it('puts text back on Escape in a field without closing the sheet', () => {
    const { column, onClose } = setup();
    tab('Header');
    const input = screen.getByRole('textbox', { name: 'Text' }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Px' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input.value).toBe('');
    expect(column()).toBeUndefined();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('turns cell parts on in place and reorders them from the keyboard', () => {
    const { column } = setup();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show data bar' }));
    expect(column()?.cells?.parts).toEqual(['value', 'bar']);
    const list = screen.getByRole('list', { name: 'Cell parts' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Change arrow', 'Value', 'Data bar', 'Change badge', 'Value as a pill', 'Heat map', 'Sparkline']);
    fireEvent.keyDown(within(list).getAllByRole('listitem')[2]!, { key: 'ArrowUp', altKey: true });
    expect(column()?.cells?.parts).toEqual(['bar', 'value']);
  });

  it('sets live cues: flash, pill colors in place of the value, and the bar against another column', () => {
    const { controller, column } = setup();
    fireEvent.click(screen.getByRole('radio', { name: 'Up and down' }));
    expect(column()?.cells).toEqual({ flash: 'tick' });

    // A pill can stand in for the value: then the value can be switched off.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show value as a pill' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show value' }));
    expect(column()?.cells?.parts).toEqual(['pill']);
    const add = screen.getByRole('textbox', { name: 'New pill value' });
    fireEvent.change(add, { target: { value: 'BUY' } });
    fireEvent.keyDown(add, { key: 'Enter' });
    expect(Object.keys(column()?.cells?.pills ?? {})).toEqual(['BUY']);
    expect(screen.getByRole('textbox', { name: 'New pill value' })).toHaveProperty('value', '');
    fireEvent.click(screen.getByRole('button', { name: 'Remove BUY' }));
    expect(column()?.cells?.pills).toBeUndefined();
    // Switching the pill off brings the value back.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show value as a pill' }));
    expect(column()?.cells?.parts).toBeUndefined();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Show data bar' }));
    expect(screen.getByRole('combobox', { name: 'Bar length' })).toBeTruthy();
    controller.apply({ op: 'cells.update', columns: ['price'], patch: { barOf: 'qty' } });
    expect(column()?.cells?.barOf).toBe('qty');
  });

  it('edits borders per side and the number format, and lists what changed', () => {
    const { column } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'bottom border' }));
    fireEvent.click(screen.getByRole('button', { name: 'top border' }));
    fireEvent.click(screen.getByRole('radio', { name: 'dashed' }));
    expect(column()?.format).toEqual({ border: ['top', 'bottom'], borderStyle: 'dashed' });

    fireEvent.click(screen.getByRole('radio', { name: 'M' }));
    fireEvent.click(screen.getByRole('radio', { name: '(1.00)' }));
    fireEvent.click(screen.getByRole('button', { name: 'More decimals' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Color by sign' }));
    expect(column()?.format).toMatchObject({ scale: 'M', negative: 'parens', decimals: 1, signColors: true });

    fireEvent.click(screen.getByRole('button', { name: /unsaved changes$/ }));
    const list = screen.getAllByRole('dialog').at(-1)!;
    expect(list.textContent).toMatch(/Numbers.*Cells/);
  });

  it('stacks templates, takes one off, saves the column’s look and deletes a saved one', () => {
    const { controller, column } = setup();
    act(() => void controller.apply({ op: 'format.addTemplate', columns: ['price'], template: 'price' }));
    act(() => void controller.apply({ op: 'format.update', columns: ['price'], patch: { bold: true } }));
    const list = screen.getByRole('list', { name: 'Templates on this column' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Price']);

    // Saved from what the column shows: the template and its own bold together.
    const save = screen.getByRole('textbox', { name: 'Save as template' });
    fireEvent.change(save, { target: { value: 'House' } });
    fireEvent.keyDown(save, { key: 'Enter' });
    expect(controller.layout.templates).toEqual({ 't-house': { name: 'House', format: { align: 'right', numberStyle: 'number', decimals: 2, thousands: true, bold: true } } });
    expect(screen.getByRole('textbox', { name: 'Save as template' })).toHaveProperty('value', '');

    act(() => void controller.apply({ op: 'format.addTemplate', columns: ['price'], template: 't-house' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Price' }));
    expect(column()?.templates).toEqual(['t-house']);
    fireEvent.click(screen.getByRole('button', { name: 'Delete template House' }));
    expect(controller.layout.templates).toBeUndefined();
    expect(column()?.templates).toBeUndefined();
  });

  it('picks a currency, checks a format code, and offers dates for a text column', () => {
    const { controller, column } = setup();
    expect(screen.queryByRole('combobox', { name: 'Currency' })).toBeNull();
    act(() => void controller.apply({ op: 'format.update', columns: ['price'], patch: { numberStyle: 'accounting' } }));
    expect(screen.getByRole('combobox', { name: 'Currency' }).textContent).toBe('USD');

    const code = screen.getByRole('textbox', { name: 'Format code' });
    fireEvent.change(code, { target: { value: '[Glow]0' } });
    fireEvent.keyDown(code, { key: 'Enter' });
    expect(screen.getByRole('alert').textContent).toBe('Unknown [Glow]');
    expect(column()?.format?.code).toBeUndefined();
    fireEvent.change(code, { target: { value: '0.0;[Red]-0.0' } });
    fireEvent.keyDown(code, { key: 'Enter' });
    expect(column()?.format?.code).toBe('0.0;[Red]-0.0');
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();

    setup('text');
    expect(screen.queryByRole('combobox', { name: 'Number style' })).toBeNull();
    expect(screen.getByText('Value format')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Date or time format' })).toBeTruthy();
  });

  it('applies valid JSON, explains invalid JSON, and resets the column from the menu', () => {
    const { column, onClose } = setup();
    menu('More column actions', 'Edit as JSON');
    const box = screen.getByRole('textbox', { name: 'Column layout JSON' });
    fireEvent.change(box, { target: { value: '{"format": {"color": "url(x)"}}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply JSON' }));
    expect(screen.getByRole('alert').textContent).toMatch(/isn’t a column layout/);
    fireEvent.change(box, { target: { value: '{"format": {"italic": true}}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply JSON' }));
    expect(column()).toEqual({ format: { italic: true } });

    fireEvent.click(screen.getByRole('button', { name: 'Back to settings' }));
    menu('More column actions', 'Reset column');
    expect(column()).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('Column list and groups', () => {
  function studio() {
    const controller = new LayoutController();
    const onColumnState = vi.fn();
    const columns = [
      { id: 'symbol', name: 'Symbol', type: 'text' as const, width: 90 },
      { id: 'qty', name: 'Qty', type: 'number' as const, width: 80 },
      { id: 'price', name: 'Price', type: 'number' as const, width: 100, pinned: 'left' as const },
    ];
    render(<ColumnInspector controller={controller} columns={columns} colId="symbol" onColumnChange={() => {}} onClose={() => {}} onColumnState={onColumnState} />);
    fireEvent.click(screen.getByRole('button', { name: 'All columns' }));
    return { controller, onColumnState };
  }

  it('opens on what the grid asks for: the list with columns ticked, or a group', () => {
    const controller = new LayoutController();
    controller.apply({ op: 'group.create', group: 'trade', label: 'Trade', columns: ['qty', 'price'] });
    const columns = [
      { id: 'symbol', name: 'Symbol' },
      { id: 'qty', name: 'Qty' },
      { id: 'price', name: 'Price' },
    ];
    const props = { controller, columns, colId: 'symbol', onColumnChange: () => {}, onClose: () => {} };
    const { rerender } = render(<ColumnInspector {...props} request={{ list: true, pick: ['symbol'] }} />);
    expect(screen.getByRole('checkbox', { name: 'Select Symbol' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('button', { name: 'Group 1 selected' })).toBeTruthy();
    rerender(<ColumnInspector {...props} request={{ group: 'trade' }} />);
    expect(screen.getByRole('dialog', { name: 'Customize group Trade' })).toBeTruthy();
    // A new plain request (Customize column…) goes back to the column.
    rerender(<ColumnInspector {...props} request={{}} />);
    expect(screen.getByRole('dialog', { name: 'Customize Symbol' })).toBeTruthy();
  });

  it('groups the selected columns and opens the group in the editor', () => {
    const { controller } = studio();
    const group = screen.getByRole('button', { name: 'Group' }) as HTMLButtonElement;
    expect(group.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Qty' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Price' }));
    fireEvent.click(screen.getByRole('button', { name: 'Group 2 selected' }));
    expect(controller.layout.groups).toEqual({ 'group-1': { label: 'Group 1', columns: ['qty', 'price'] } });
    expect(screen.getByRole('dialog', { name: 'Customize group Group 1' })).toBeTruthy();
    expect(screen.getByText('Group of 2 columns')).toBeTruthy();
  });

  it('renames, sets when each column shows, styles the header and ungroups', () => {
    const { controller } = studio();
    act(() => void controller.apply({ op: 'group.create', group: 'trade', label: 'Trade', columns: ['qty', 'price'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Trade' }));
    const text = screen.getByRole('textbox', { name: 'Text' });
    fireEvent.change(text, { target: { value: 'Execution' } });
    fireEvent.keyDown(text, { key: 'Enter' });
    fireEvent.click(screen.getByRole('switch', { name: 'Keep together' }));

    // Each column: Always, Open or Closed. Price open-only leaves Qty as all that shows while closed.
    const shows = (col: string) => within(screen.getByRole('radiogroup', { name: `When ${col} shows` }));
    fireEvent.click(shows('Price').getByRole('radio', { name: 'Open' }));
    expect(controller.layout.groups?.trade).toEqual({ label: 'Execution', columns: ['qty', 'price'], keepTogether: true, show: { price: 'open' } });
    expect((shows('Qty').getByRole('radio', { name: 'Open' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(shows('Qty').getByRole('radio', { name: 'Closed' }));
    expect(controller.layout.groups?.trade?.show).toEqual({ price: 'open', qty: 'closed' });
    // What shows in each state, in words.
    expect(screen.getByLabelText('What shows').textContent).toBe('While openPriceWhile closedQty');
    expect(screen.getByRole('combobox', { name: 'Add a column to the group' })).toBeTruthy();

    // The Header tab styles the group header.
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Header' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Header' }));
    expect(screen.getByRole('region', { name: 'Fill and alignment' })).toBeTruthy();

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Columns' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Price from the group' }));
    expect(controller.layout.groups?.trade).toEqual({ label: 'Execution', columns: ['qty'], keepTogether: true });
    fireEvent.click(screen.getByRole('button', { name: 'Ungroup' }));
    expect(controller.layout.groups).toBeUndefined();
    // With the group gone, the editor goes back to the column.
    expect(screen.getByRole('dialog', { name: 'Customize Symbol' })).toBeTruthy();
  });

  it('shows, pins and sizes columns through the grid, and searches by name', () => {
    const { onColumnState } = studio();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show Qty' }));
    expect(onColumnState).toHaveBeenLastCalledWith('qty', { hide: true });
    const width = screen.getByRole('textbox', { name: 'Width of Price' });
    expect((width as HTMLInputElement).value).toBe('100');
    fireEvent.change(width, { target: { value: '140' } });
    fireEvent.keyDown(width, { key: 'Enter' });
    expect(onColumnState).toHaveBeenLastCalledWith('price', { width: 140 });

    fireEvent.change(screen.getByRole('textbox', { name: 'Search columns' }), { target: { value: 'pri' } });
    expect(within(screen.getByRole('list', { name: 'Columns' })).getAllByRole('listitem')).toHaveLength(1);
  });
});
