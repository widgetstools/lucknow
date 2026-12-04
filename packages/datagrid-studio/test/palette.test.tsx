import { LayoutController } from '@widgetstools/grid-config';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { CommandPalette, type StudioRequest } from '../src';

afterEach(cleanup);

function setup() {
  const controller = new LayoutController();
  controller.apply({ op: 'header.update', columns: ['price'], patch: { label: 'Px' } });
  const ran: string[] = [];
  const opened: [string | undefined, StudioRequest | undefined][] = [];
  let closed = 0;
  render(
    <CommandPalette
      controller={controller}
      columns={[
        { id: 'symbol', name: 'Symbol', type: 'text' },
        { id: 'price', name: 'Price', type: 'number' },
      ]}
      colId="price"
      actions={[{ id: 'autosize', label: 'Autosize columns', keywords: 'fit width', run: () => ran.push('autosize') }]}
      onOpen={(c, r) => opened.push([c, r])}
      panels={{ rules: true, alerts: false, options: true }}
      onClose={() => closed++}
    />,
  );
  const search = screen.getByRole('combobox', { name: 'Search actions' });
  const type = (q: string) => fireEvent.change(search, { target: { value: q } });
  const options = () => screen.queryAllByRole('option').map((o) => o.textContent);
  return { controller, ran, opened, closed: () => closed, search, type, options };
}

describe('Command palette', () => {
  it('lists undo, the grid’s actions, the focused column’s and what it opens, and runs one with Enter', () => {
    const p = setup();
    expect(p.options()).toEqual([
      expect.stringMatching(/^Undo Price: header text “Px”/),
      'Autosize columns',
      'Bold Px',
      'Italic Px',
      'Underline Px',
      'Align Px left',
      'Align Px center',
      'Align Px right',
      expect.stringMatching(/^Customize Px(⌘I|Ctrl\+I)$/),
      'All columns and groups',
      'Rules',
      'Saved filters',
      'Add calculated column',
      'Grid options',
    ]);
    expect(screen.queryByText('Alerts')).toBeNull();
    fireEvent.keyDown(p.search, { key: 'ArrowDown' });
    fireEvent.keyDown(p.search, { key: 'Enter' });
    expect(p.ran).toEqual(['autosize']);
    expect(p.closed()).toBe(1);
  });

  it('finds a column’s settings by its label or its own name, and applies them as layout operations', () => {
    const p = setup();
    p.type('currency px');
    expect(p.options()).toEqual(['Format Px as currency']);
    p.type('bold price');
    expect(p.options()[0]).toBe('Bold Px');
    fireEvent.keyDown(p.search, { key: 'Enter' });
    expect(p.controller.layout.columns.price?.format).toEqual({ bold: true });
    expect(p.controller.undoLabel).toMatch(/Px|price/i);
    // Numbers only for number columns.
    p.type('currency symbol');
    expect(p.options()).toEqual([]);
    expect(screen.getByText(/Nothing matches/)).toBeTruthy();
  });

  it('moves with the arrow keys, and opens the options panel at an option', () => {
    const p = setup();
    p.type('row height');
    const all = p.options();
    expect(all[0]).toMatch(/^rowHeight/);
    expect(screen.getByText('Grid option')).toBeTruthy();
    fireEvent.keyDown(p.search, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]!.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(p.search, { key: 'ArrowUp' });
    fireEvent.click(screen.getAllByRole('option')[0]!);
    expect(p.opened).toEqual([['price', { section: 'options', item: 'rowHeight' }]]);
  });

  it('offers undo with what it undoes', () => {
    const p = setup();
    p.type('undo');
    expect(p.options()[0]).toMatch(/^Undo Price: header text “Px”/);
    fireEvent.keyDown(p.search, { key: 'Enter' });
    expect(p.controller.layout.columns.price).toBeUndefined();
  });
});
