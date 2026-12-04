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

describe('ColumnInspector', () => {
  it('sets the header label on Enter as one undoable change, and marks the row as changed', () => {
    const { controller, column } = setup();
    const input = screen.getByRole('textbox', { name: 'Text' });
    fireEvent.change(input, { target: { value: 'Px' } });
    expect(column()).toBeUndefined();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(column()?.header).toEqual({ label: 'Px' });
    expect(screen.getByRole('button', { name: 'Reset text' })).toBeTruthy();
    expect(screen.getByText('1 unsaved change')).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: 'Bold' }));
    expect(column()?.format?.header).toEqual({ bold: true });
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Bold' }), { key: 'z', metaKey: true, ctrlKey: true });
    expect(column()?.format).toBeUndefined();
    expect(controller.canUndo).toBe(true);
  });

  it('turns cell parts on in place and reorders them from the keyboard', () => {
    const { column } = setup();
    tab('Cells');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show data bar' }));
    expect(column()?.cells?.parts).toEqual(['value', 'bar']);
    const list = screen.getByRole('list', { name: 'Cell parts' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Change arrow', 'Value', 'Data bar', 'Change badge']);
    fireEvent.keyDown(within(list).getAllByRole('listitem')[2]!, { key: 'ArrowUp', altKey: true });
    expect(column()?.cells?.parts).toEqual(['bar', 'value']);
  });

  it('edits borders per side, and formats numbers with a live preview', () => {
    const { column } = setup();
    tab('Cells');
    fireEvent.click(screen.getByRole('button', { name: 'bottom border' }));
    fireEvent.click(screen.getByRole('button', { name: 'top border' }));
    fireEvent.click(screen.getByRole('radio', { name: 'dashed' }));
    expect(column()?.format).toEqual({ border: ['top', 'bottom'], borderStyle: 'dashed' });

    tab('Format');
    fireEvent.click(screen.getByRole('radio', { name: 'M' }));
    fireEvent.click(screen.getByRole('radio', { name: '(1.00)' }));
    expect(screen.getByLabelText('Preview').textContent).toBe('(1.234567891M)');
    fireEvent.click(screen.getByRole('button', { name: 'More decimals' }));
    expect(screen.getByLabelText('Preview').textContent).toBe('(1.2M)');
  });

  it('applies valid JSON, explains invalid JSON, and resets the column', () => {
    const { column, onClose } = setup();
    tab('JSON');
    const box = screen.getByRole('textbox', { name: 'Column layout JSON' });
    fireEvent.change(box, { target: { value: '{"format": {"color": "url(x)"}}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply JSON' }));
    expect(screen.getByRole('alert').textContent).toMatch(/isn’t a column layout/);
    fireEvent.change(box, { target: { value: '{"format": {"italic": true}}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply JSON' }));
    expect(column()).toEqual({ format: { italic: true } });

    fireEvent.click(screen.getByRole('button', { name: 'Reset column' }));
    expect(column()).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalled();
  });
});
