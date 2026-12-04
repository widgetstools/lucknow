import { EditorView } from '@codemirror/view';
import { compileExpr, LayoutController, type ExprColumn } from '@widgetstools/grid-config';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ColumnInspector, type AlertNotice, type StudioAlerts, type StudioExpressions, type StudioRequest } from '../src';

afterEach(cleanup);

const COLUMNS: ExprColumn[] = [
  { id: 'symbol', name: 'Symbol', type: 'text' },
  { id: 'side', name: 'Side', type: 'text' },
  { id: 'notional', name: 'Notional', type: 'number' },
];
const ROWS = [
  { symbol: 'AAPL', side: 'SELL', notional: 2_000_000 },
  { symbol: 'MSFT', side: 'BUY', notional: 500_000 },
  { symbol: 'AMZN', side: 'SELL', notional: 100 },
];

/** A stand-in for the grid's ExpressionRuntime: the real compiler over three rows. */
function fakeExpressions(controller: LayoutController): StudioExpressions & { rows: typeof ROWS } {
  const check = (src: string) => {
    const r = compileExpr(src, { columns: COLUMNS });
    return r.ok ? { ok: true as const, expr: r } : { ok: false as const, issues: r.issues };
  };
  // Methods that need `this`, as on the grid's runtime, so the studio must call them as methods.
  return {
    rows: ROWS,
    columns() {
      return this.rows ? COLUMNS : [];
    },
    check(src: string) {
      if (!this.rows) throw new Error('called without this');
      return check(src);
    },
    status: (kind, id) => {
      if (kind === 'rule') return check(controller.layout.rules!.find((r) => r.id === id)!.when);
      if (kind === 'calc') return check(controller.layout.calculated![id]!.expression);
      const alert = controller.layout.alerts!.find((a) => a.id === id)!;
      const r = check(alert.when);
      return alert.scope === 'book' && r.ok && r.expr.columns.length ? { ok: false, issues: [{ from: 0, to: 1, message: 'A book alert reads totals' }] } : r;
    },
    count: (src) => {
      const r = check(src);
      return { matches: r.ok ? ROWS.filter((row) => r.expr.run(row) === true).length : 0, rows: ROWS.length };
    },
    preview: (src, n = 3) => {
      const r = check(src);
      return r.ok ? ROWS.slice(0, n).map((row) => ({ label: row.symbol, value: r.expr.run(row) })) : [];
    },
  };
}

/** A stand-in for the grid's alert center: a log, and a test that logs what it shows. */
function fakeAlerts(controller: LayoutController): StudioAlerts & { tested: string[] } {
  const listeners = new Set<(n: AlertNotice | null) => void>();
  const center = {
    log: [] as AlertNotice[],
    subscribe(fn: (n: AlertNotice | null) => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    clear() {
      center.log = [];
      listeners.forEach((fn) => fn(null));
    },
  };
  return {
    center,
    tested: [],
    test(id) {
      const a = controller.layout.alerts!.find((x) => x.id === id)!;
      const n: AlertNotice = { id: center.log.length + 1, alertId: null, name: `${a.name} (test)`, severity: a.severity, message: a.message, at: 0 };
      center.log = [n, ...center.log];
      listeners.forEach((fn) => fn(n));
      this.tested.push(id);
      return true;
    },
  };
}

function setup(request: StudioRequest) {
  const controller = new LayoutController();
  const alerts = fakeAlerts(controller);
  let colId = 'notional';
  const props = () => ({
    controller,
    columns: COLUMNS.map((c) => ({ id: c.id, name: c.name, type: c.type as 'text' | 'number' })),
    colId,
    onColumnChange: (id: string) => ((colId = id), rerender(<ColumnInspector {...props()} />)),
    onClose: () => {},
    request,
    expressions: fakeExpressions(controller),
    alerts,
    gridOptions: { value: (name: string) => ({ rowHeight: 25, tooltipTrigger: 'hover', animateRows: true })[name] },
    linkable: () => [{ id: 'orders', name: 'Orders', columns: [{ id: 'orderSymbol', name: 'Symbol' }, { id: 'side', name: 'Side' }] }],
  });
  const { rerender } = render(<ColumnInspector {...props()} />);
  return { controller, alerts, colId: () => colId };
}

/** Every live status line's text: the expression's, and the Alerts list's toast limit. */
const statusText = () => screen.getAllByRole('status').map((e) => e.textContent).join(' ');

/** Types into the CodeMirror editor named `label`, replacing its text. */
function typeExpr(label: string, text: string) {
  const view = EditorView.findFromDOM(screen.getByRole('textbox', { name: label }))!;
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }));
}

describe('Rules', () => {
  it('adds a rule, applies a condition with a live match count, styles it and switches it off', async () => {
    const { controller } = setup({ section: 'rules' });
    expect(screen.getByText('Add a rule to edit it here.')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'New rule' })[0]!);
    expect(controller.layout.rules).toEqual([{ id: 'rule-1', name: 'Rule 1', target: 'row', when: 'TRUE', style: {} }]);

    typeExpr('Condition', '[Notional] >= 1000000 AND [Side] = "SELL"');
    expect(screen.getByRole('status').textContent).toContain('matches 1 of 3 rows');
    expect(controller.layout.rules![0]!.when).toBe('TRUE');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(controller.layout.rules![0]!.when).toBe('[Notional] >= 1000000 AND [Side] = "SELL"');

    // A mistake says what is wrong, and can't be applied.
    typeExpr('Condition', '[Notionl] > 1');
    expect(screen.getByRole('status').textContent).toMatch(/Notionl/);
    expect((screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('radio', { name: 'Bold' }));
    expect(controller.layout.rules![0]!.style).toEqual({ bold: true });
    fireEvent.click(screen.getByRole('radio', { name: 'Cells' }));
    expect(controller.layout.rules![0]!.target).toBe('cells');

    const list = screen.getByRole('list', { name: 'Rules' });
    fireEvent.click(within(list).getByRole('switch', { name: 'Rule 1 on' }));
    expect(controller.layout.rules![0]!.off).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Delete rule' }));
    expect(controller.layout.rules).toBeUndefined();
  });

  it('flashes a rule’s cells when a row starts to match, and marks a corner', () => {
    const { controller } = setup({ section: 'rules' });
    fireEvent.click(screen.getAllByRole('button', { name: 'New rule' })[0]!);
    fireEvent.click(screen.getByRole('switch', { name: 'Flash when a row starts to match' }));
    fireEvent.click(screen.getByRole('button', { name: /^Corner mark/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Warning' }));
    expect(controller.layout.rules![0]).toMatchObject({ flash: true, mark: 'var(--warning, #d4a017)' });
    fireEvent.click(screen.getByRole('button', { name: 'Reset corner mark' }));
    expect(controller.layout.rules![0]!.mark).toBeUndefined();
    // Cells rules can write their numbers another way; a rule doesn't color by sign.
    expect(screen.queryByRole('radio', { name: 'M' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Cells' }));
    fireEvent.click(screen.getByRole('radio', { name: 'M' }));
    expect(controller.layout.rules![0]!.format).toEqual({ scale: 'M' });
    expect(screen.queryByRole('switch', { name: 'Color by sign' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reset scale' }));
    expect(controller.layout.rules![0]!.format).toBeUndefined();
    // Header rules read no row: they never flash.
    fireEvent.click(screen.getByRole('radio', { name: 'Header' }));
    expect(screen.queryByRole('switch', { name: 'Flash when a row starts to match' })).toBeNull();
  });

  it('reorders rules with Alt+arrow keys', () => {
    const { controller } = setup({ section: 'rules' });
    const add = () => fireEvent.click(screen.getAllByRole('button', { name: 'New rule' })[0]!);
    add();
    add();
    const first = within(screen.getByRole('list', { name: 'Rules' })).getAllByRole('listitem')[0]!;
    fireEvent.keyDown(first, { key: 'ArrowDown', altKey: true });
    expect(controller.layout.rules!.map((r) => r.id)).toEqual(['rule-2', 'rule-1']);
  });
});

describe('Calculated columns', () => {
  it('adds a column after another, with the type and a preview first, then edits its formula', () => {
    const { controller, colId } = setup({ section: 'calculated', after: 'side' });
    const add = screen.getByRole('button', { name: 'Add column' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);

    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Signed' } });
    typeExpr('Formula', 'IF([Side] = "SELL", -1, 1) * [Notional]');
    expect(screen.getByRole('status').textContent).toContain('Number');
    const preview = screen.getByRole('region', { name: 'Preview' });
    expect(within(preview).getByText('AAPL')).toBeTruthy();
    expect(within(preview).getByText('-2,000,000')).toBeTruthy();

    // A name another column has is refused.
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'side' } });
    expect(screen.getByText('Another column has this name.')).toBeTruthy();
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Signed' } });

    fireEvent.click(add);
    expect(controller.layout.calculated).toEqual({ 'calc-1': { name: 'Signed', expression: 'IF([Side] = "SELL", -1, 1) * [Notional]', after: 'side' } });
    // Then the column editor shows it.
    expect(colId()).toBe('calc-1');
  });
});

describe('Editing', () => {
  it('sets who can edit, the editor and its limits, and checks on a new value', () => {
    const { controller } = setup({});
    const editing = () => controller.layout.columns.notional?.editing;
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Editing' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Editing' }));

    fireEvent.click(screen.getByRole('radio', { name: 'Never' }));
    expect(editing()).toEqual({ editable: false });
    fireEvent.click(screen.getByRole('radio', { name: 'When…' }));
    typeExpr('Rows that can be edited', '[Side] = "SELL"');
    expect(screen.getByRole('status').textContent).toContain('2 of 3 rows can be edited now');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(editing()).toEqual({ editable: '[Side] = "SELL"' });

    // The editor type is a Radix select, which jsdom can't open: set it as the menu would.
    expect(screen.getByRole('combobox', { name: 'Editor type' })).toBeTruthy();
    act(() => void controller.apply({ op: 'editing.setEditor', columns: ['notional'], editor: { type: 'number' } }));
    const min = screen.getByRole('textbox', { name: 'Lowest value' });
    fireEvent.change(min, { target: { value: '0' } });
    fireEvent.blur(min);
    expect(editing()!.editor).toEqual({ type: 'number', min: 0 });
    // A lowest value above the highest isn't applied.
    const max = screen.getByRole('textbox', { name: 'Highest value' });
    fireEvent.change(max, { target: { value: '-5' } });
    fireEvent.blur(max);
    expect(editing()!.editor).toEqual({ type: 'number', min: 0 });

    fireEvent.click(screen.getByRole('button', { name: 'Add check' }));
    expect(editing()!.checks).toEqual([{ id: 'check-1', when: '[Notional] < 0', action: 'block', message: 'Notional can’t be negative' }]);
    fireEvent.click(screen.getByRole('radio', { name: 'Warn' }));
    expect(editing()!.checks![0]!.action).toBe('warn');
    fireEvent.click(screen.getByRole('button', { name: 'Remove check' }));
    expect(editing()!.checks).toBeUndefined();
  });
});

describe('Alerts', () => {
  it('adds an alert, sets when it fires and what it says, tests it, and shows the log', () => {
    const { controller, alerts } = setup({ section: 'alerts' });
    expect(screen.getByText('Add an alert to edit it here.')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'New alert' })[0]!);
    const alert = () => controller.layout.alerts![0]!;
    expect(alert()).toMatchObject({ id: 'alert-1', scope: 'row', when: 'FALSE', severity: 'warning' });

    typeExpr('Condition', '[Notional] > 1000');
    expect(statusText()).toContain('matches 2 of 3 rows');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(alert().when).toBe('[Notional] > 1000');

    const message = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.change(message, { target: { value: '{Symbol} is large' } });
    fireEvent.blur(message);
    fireEvent.click(screen.getByRole('radio', { name: 'Critical' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Flash the row' }));
    const quiet = screen.getByRole('textbox', { name: 'Quiet period in seconds' });
    fireEvent.change(quiet, { target: { value: '5' } });
    fireEvent.blur(quiet);
    expect(alert()).toMatchObject({ message: '{Symbol} is large', severity: 'critical', flash: true, quietMs: 5000 });

    // A book alert reads totals, not a row.
    fireEvent.click(screen.getByRole('radio', { name: 'Whole book' }));
    expect(screen.getByText(/saved condition doesn’t run/)).toBeTruthy();
    typeExpr('Condition', '[Notional] > 1');
    expect(statusText()).toMatch(/reads totals, not a row/);
    expect((screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled).toBe(true);
    typeExpr('Condition', 'TRUE');
    expect(statusText()).toContain('true now');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    fireEvent.click(screen.getByRole('button', { name: 'Test now' }));
    expect(alerts.tested).toEqual(['alert-1']);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Log (1)' }));
    const log = screen.getByRole('list', { name: 'Alert log' });
    expect(within(log).getByText('{Symbol} is large')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear log' }));
    expect(screen.queryByRole('list', { name: 'Alert log' })).toBeNull();

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Alerts' }));
    fireEvent.click(within(screen.getByRole('list', { name: 'Alerts' })).getByRole('switch', { name: 'Alert 1 on' }));
    expect(alert().off).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete alert' }));
    expect(controller.layout.alerts).toBeUndefined();
  });
});

describe('Grid options', () => {
  it('finds options by words, sets each by its type, resets it, and asks before one that rebuilds the grid', () => {
    const { controller } = setup({ section: 'options' });
    const search = screen.getByRole('textbox', { name: 'Search grid options' });
    fireEvent.change(search, { target: { value: 'row height' } });
    const list = screen.getByRole('list', { name: 'Grid options' });
    expect(within(list).getAllByRole('listitem')[0]!.textContent).toMatch(/^rowHeight/);

    // A number: shown as the grid has it, committed on Enter.
    const height = screen.getByRole('textbox', { name: 'rowHeight' });
    expect(height).toHaveProperty('value', '25');
    fireEvent.change(height, { target: { value: '36' } });
    fireEvent.keyDown(height, { key: 'Enter' });
    expect(controller.layout.options).toEqual({ rowHeight: 36 });
    expect(screen.getByRole('radio', { name: 'Changed 1' })).toBeTruthy();

    // An expression, checked and previewed against the rows.
    typeExpr('getRowHeight', 'IF([Notional] > 1000000, 40, 28)');
    expect(screen.getByText(/first rows: 40px, 28px, 28px/)).toBeTruthy();
    fireEvent.click(within(screen.getByText('getRowHeight').closest('[data-option]') as HTMLElement).getByRole('button', { name: 'Apply' }));
    expect(controller.layout.options?.getRowHeight).toBe('IF([Notional] > 1000000, 40, 28)');

    // A boolean, and reset.
    fireEvent.change(search, { target: { value: 'animateRows' } });
    fireEvent.click(screen.getByRole('switch', { name: 'animateRows' }));
    expect(controller.layout.options?.animateRows).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Reset animateRows' }));
    expect(controller.layout.options?.animateRows).toBeUndefined();

    // An object, as JSON; a bad one says why and changes nothing.
    fireEvent.change(search, { target: { value: 'statusBar' } });
    fireEvent.click(within(screen.getByText('statusBar').closest('[data-option]') as HTMLElement).getByRole('button', { name: 'Edit JSON' }));
    const json = screen.getByRole('textbox', { name: 'statusBar JSON' });
    fireEvent.change(json, { target: { value: '{"statusPanels": [' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply JSON' }));
    expect(screen.getByRole('alert').textContent).toBeTruthy();
    fireEvent.change(json, { target: { value: '{"statusPanels": [{"statusPanel": "agTotalRowCountComponent"}]}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply JSON' }));
    expect(controller.layout.options?.statusBar).toEqual({ statusPanels: [{ statusPanel: 'agTotalRowCountComponent' }] });

    // A function is set in code: no control.
    fireEvent.change(search, { target: { value: 'getRowId' } });
    expect(screen.getByText('getRowId').closest('[data-option]')!.textContent).toMatch(/set it in code/);

    // One the grid reads only at creation asks first: Cancel changes nothing, Rebuild grid sets it.
    fireEvent.change(search, { target: { value: 'tooltipTrigger' } });
    const before = controller.version;
    const pick = () => {
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'tooltipTrigger' }), { key: 'Enter' });
      fireEvent.click(screen.getByRole('option', { name: 'focus' }));
    };
    pick();
    expect(screen.getByRole('alertdialog', { name: 'Rebuild the grid?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(controller.version).toBe(before);
    pick();
    fireEvent.click(screen.getByRole('button', { name: 'Rebuild grid' }));
    expect(controller.layout.options?.tooltipTrigger).toBe('focus');
    expect(screen.queryByRole('alertdialog')).toBeNull();

    // Changed lists what this layout sets. The panel stands alone: no way back to a column.
    fireEvent.change(search, { target: { value: '' } });
    fireEvent.click(screen.getByRole('radio', { name: /^Changed/ }));
    expect(within(list).getAllByRole('listitem').map((li) => li.querySelector('[data-option]')!.getAttribute('data-option'))).toEqual(['getRowHeight', 'rowHeight', 'statusBar', 'tooltipTrigger']);
    expect(screen.queryByRole('button', { name: 'Back to columns' })).toBeNull();
  });

  it('sets density and light and dark colors under Appearance', () => {
    const { controller } = setup({ section: 'options' });
    fireEvent.click(screen.getByRole('radio', { name: 'Appearance' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Compact' }));
    expect(controller.layout.theme).toEqual({ density: 'compact' });
    fireEvent.click(screen.getByRole('button', { name: /^Tick up, dark/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Info' }));
    expect(controller.layout.theme?.colors).toEqual({ tickUp: { dark: 'var(--info, #2563eb)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset tick up' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Normal' }));
    expect(controller.layout.theme).toBeUndefined();
    // Searching goes back to the options.
    fireEvent.change(screen.getByRole('textbox', { name: 'Search grid options' }), { target: { value: 'rowHeight' } });
    expect(screen.getByRole('list', { name: 'Grid options' })).toBeTruthy();
  });
});

describe('Condition builder', () => {
  // Radix Select reads pointer capture and scrolls its options into view: jsdom has neither.
  Object.assign(Element.prototype, { hasPointerCapture: () => false, releasePointerCapture: () => {}, scrollIntoView: () => {} });
  const pick = (label: string, option: string) => {
    fireEvent.pointerDown(screen.getByRole('combobox', { name: label }), { button: 0, ctrlKey: false, pointerType: 'mouse' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };

  it('makes a rule that leaves rows out without typing an expression', () => {
    const { controller } = setup({ section: 'rules' });
    fireEvent.click(screen.getAllByRole('button', { name: 'New rule' })[0]!);
    fireEvent.click(screen.getByRole('radio', { name: 'Leave out' }));
    expect(controller.layout.rules![0]!.target).toBe('exclude');
    // A rule that leaves rows out has no style.
    expect(screen.queryByRole('radio', { name: 'Bold' })).toBeNull();
    expect(screen.getByText(/left out of the grid while the condition holds/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Build without typing' }));
    pick('Column 1', 'Side');
    pick('Test 1', 'is one of');
    fireEvent.change(screen.getByRole('textbox', { name: 'Value 1' }), { target: { value: 'SELL, "SHORT"' } });
    expect(screen.getByRole('status').textContent).toContain('matches 2 of 3 rows');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(controller.layout.rules![0]!.when).toBe('[Side] IN ("SELL", """SHORT""")');

    // Another line, any of them.
    fireEvent.click(screen.getByRole('button', { name: 'Add a line' }));
    pick('Column 2', 'Notional');
    pick('Test 2', 'more than');
    fireEvent.change(screen.getByRole('textbox', { name: 'Value 2' }), { target: { value: '1,000,000' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Any of these' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(controller.layout.rules![0]!.when).toBe('[Side] IN ("SELL", """SHORT""") OR [Notional] > 1000000');
  });

  it('makes a saved filter, with its live count, in the Saved filters panel', () => {
    const { controller } = setup({ section: 'filters' });
    fireEvent.click(screen.getAllByRole('button', { name: 'New filter' })[0]!);
    expect(controller.layout.views).toEqual([{ id: 'view-1', name: 'Filter 1', when: 'TRUE' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Build without typing' }));
    pick('Column 1', 'Notional');
    pick('Test 1', 'at least');
    fireEvent.change(screen.getByRole('textbox', { name: 'Value 1' }), { target: { value: '500000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(controller.layout.views![0]!.when).toBe('[Notional] >= 500000');
    expect(within(screen.getByRole('list', { name: 'Saved filters' })).getByText('2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete filter' }));
    expect(controller.layout.views).toBeUndefined();
  });

  it('follows a row picked in another grid, column by column', () => {
    const { controller } = setup({ section: 'filters' });
    fireEvent.click(screen.getByRole('button', { name: 'Follow another grid' }));
    pick('Grid to follow', 'Orders');
    // Starts from a column both grids have.
    expect(controller.layout.link).toEqual({ grid: 'orders', match: [{ column: 'side', from: 'side' }] });
    pick("This grid's column 1", 'Symbol');
    pick('Their column 1', 'Symbol');
    fireEvent.click(screen.getByRole('radio', { name: 'No rows' }));
    expect(controller.layout.link).toEqual({ grid: 'orders', match: [{ column: 'symbol', from: 'orderSymbol' }], empty: 'none' });
    expect(screen.getByRole('button', { name: 'Follows Orders' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop following' }));
    expect(controller.layout.link).toBeUndefined();
  });

  it('limits alert toasts from the Alerts panel', () => {
    const { controller } = setup({ section: 'alerts' });
    fireEvent.click(screen.getByRole('button', { name: 'More toasts' }));
    expect(controller.layout.alertLimit).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'More toasts' }));
    expect(controller.layout.alertLimit).toBe(3);
  });
});
