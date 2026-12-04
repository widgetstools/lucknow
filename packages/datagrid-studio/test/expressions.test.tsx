import { EditorView } from '@codemirror/view';
import { compileExpr, LayoutController, type ExprColumn } from '@widgetstools/grid-config';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ColumnInspector, type StudioExpressions, type StudioRequest } from '../src';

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
    status: (kind, id) => (kind === 'rule' ? check(controller.layout.rules!.find((r) => r.id === id)!.when) : check(controller.layout.calculated![id]!.expression)),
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

function setup(request: StudioRequest) {
  const controller = new LayoutController();
  let colId = 'notional';
  const props = () => ({
    controller,
    columns: COLUMNS.map((c) => ({ id: c.id, name: c.name, type: c.type as 'text' | 'number' })),
    colId,
    onColumnChange: (id: string) => ((colId = id), rerender(<ColumnInspector {...props()} />)),
    onClose: () => {},
    request,
    expressions: fakeExpressions(controller),
  });
  const { rerender } = render(<ColumnInspector {...props()} />);
  return { controller, colId: () => colId };
}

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
