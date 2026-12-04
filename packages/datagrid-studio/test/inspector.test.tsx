import { LayoutController } from '@widgetstools/grid-config';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ColumnInspector } from '../src';

afterEach(cleanup);

function setup() {
  const controller = new LayoutController();
  const onClose = vi.fn();
  render(
    <ColumnInspector
      controller={controller}
      columns={[{ id: 'price', name: 'Price', type: 'number' }]}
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
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Change arrow', 'Value', 'Data bar', 'Change badge']);
    fireEvent.keyDown(within(list).getAllByRole('listitem')[2]!, { key: 'ArrowUp', altKey: true });
    expect(column()?.cells?.parts).toEqual(['bar', 'value']);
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
