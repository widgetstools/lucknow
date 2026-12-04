import { describe, expect, it } from 'vitest';

import { LayoutController, applyOp, diffLayouts, emptyLayout, parseLayout, parseOp, type Alert, type Op } from '../src';

const names: Record<string, string> = { qty: 'Qty', price: 'Price' };
const check = { id: 'positive', when: '[Price] <= 0', action: 'block' as const, message: 'Price must be above zero' };
const jump: Alert = { id: 'jump', name: 'Price jump', scope: 'row', when: 'ABS(PCT_CHANGE([Price])) >= 2%', severity: 'warning', message: '{Symbol} moved {PCT_CHANGE([Price]):+0.0%}' };

describe('editing', () => {
  it('sets who can edit, the editor and checks, and drops the editing entry when empty', () => {
    const ops: Op[] = [
      { op: 'editing.setEditable', columns: ['price'], editable: '[Status] IN ("NEW", "PARTIAL")' },
      { op: 'editing.setEditor', columns: ['price'], editor: { type: 'number', min: 0, step: 0.01 } },
      { op: 'editing.addCheck', column: 'price', check },
    ];
    const a = ops.reduce(applyOp, emptyLayout());
    expect(a.columns.price?.editing).toEqual({ editable: '[Status] IN ("NEW", "PARTIAL")', editor: { type: 'number', min: 0, step: 0.01 }, checks: [check] });
    expect(applyOp(a, ops[2]!)).toBe(a);

    const b = applyOp(a, { op: 'editing.updateCheck', column: 'price', id: 'positive', patch: { action: 'warn' } });
    expect(b.columns.price?.editing?.checks?.[0]?.action).toBe('warn');
    expect(diffLayouts(a, b, { columnName: (id) => names[id] })).toEqual([{ kind: 'changed', subject: 'Price editing', detail: '1 check' }]);

    const c = [
      { op: 'editing.removeCheck', column: 'price', id: 'positive' },
      { op: 'editing.setEditor', columns: ['price'], editor: null },
      { op: 'editing.setEditable', columns: ['price'], editable: null },
    ].reduce((l, op) => applyOp(l, op as Op), b);
    expect(c.columns.price).toBeUndefined();
  });

  it('refuses limits that cross and conditions that don’t parse', () => {
    expect(() => parseOp({ op: 'editing.setEditor', columns: ['qty'], editor: { type: 'number', min: 5, max: 1 } })).toThrow();
    expect(() => parseOp({ op: 'editing.setEditable', columns: ['qty'], editable: '[Status] =' })).toThrow();
    expect(() => parseLayout({ ...emptyLayout(), columns: { qty: { editing: { checks: [{ ...check, when: 'AND' }] } } } })).toThrow();
  });

  it('explains each change in words', () => {
    const c = new LayoutController({ columnName: (id) => names[id] });
    c.apply({ op: 'editing.setEditable', columns: ['qty', 'price'], editable: false });
    expect(c.undoLabel).toBe('Qty and Price: never editable');
  });
});

describe('alerts', () => {
  it('adds, updates, switches off and removes', () => {
    const a = applyOp(emptyLayout(), { op: 'alert.add', alert: jump });
    expect(a.alerts).toEqual([jump]);
    const b = applyOp(a, { op: 'alert.update', id: 'jump', patch: { severity: 'critical', flash: true, quietMs: 10_000 } });
    expect(b.alerts?.[0]).toEqual({ ...jump, severity: 'critical', flash: true, quietMs: 10_000 });
    const c = applyOp(b, { op: 'alert.update', id: 'jump', patch: { flash: false, quietMs: null } });
    expect(c.alerts?.[0]).toEqual({ ...jump, severity: 'critical' });
    const d = applyOp(c, { op: 'alert.toggle', id: 'jump', on: false });
    expect(d.alerts?.[0]?.off).toBe(true);
    expect(diffLayouts(c, d)).toEqual([{ kind: 'changed', subject: 'Alert “Price jump”', detail: 'switched off' }]);
    expect(applyOp(d, { op: 'alert.remove', id: 'jump' }).alerts).toBeUndefined();
  });

  it('names the alert in undo labels and checks layouts from files', () => {
    const c = new LayoutController();
    c.apply({ op: 'alert.add', alert: jump });
    c.apply({ op: 'alert.toggle', id: 'jump', on: false });
    expect(c.undoLabel).toBe('Alert “Price jump” switched off');
    expect(() => parseLayout({ ...emptyLayout(), alerts: [jump, jump] })).toThrow('Each alert id once');
  });
});
