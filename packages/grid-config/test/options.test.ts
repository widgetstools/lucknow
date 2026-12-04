import { describe, expect, it } from 'vitest';

import { LayoutController, OPTION_KINDS, applyOp, diffLayouts, emptyLayout, optionIssue, optionKind, parseLayout } from '../src';
import { MOST_USED, OPTION_CATALOGUE, describeOption, searchOptions } from '../src/options';

describe('options catalogue', () => {
  it('has every current AG Grid option, with its kind, choices and whether it rebuilds the grid', () => {
    expect(OPTION_CATALOGUE.length).toBeGreaterThan(330);
    expect(Object.keys(OPTION_KINDS).sort()).toEqual(OPTION_CATALOGUE.map((o) => o.name).sort());
    expect(describeOption('rowHeight')).toMatchObject({ kind: 'number', default: '25', description: 'Default row height in pixels.' });
    expect(describeOption('domLayout')).toMatchObject({ kind: 'enum', values: ['normal', 'autoHeight', 'print'] });
    expect(describeOption('getRowId')?.kind).toBe('code');
    expect(describeOption('rowData')?.kind).toBe('managed');
    expect(describeOption('getRowHeight')).toMatchObject({ kind: 'expression', returns: 'number' });
    expect(optionKind('columnMenu')).toEqual({ kind: 'enum', initial: true, values: ['legacy', 'new'] });
    // Deprecated options are left out.
    expect(describeOption('groupSelectsChildren')).toBeUndefined();
    for (const name of MOST_USED) expect(describeOption(name), name).toBeTruthy();
  });

  it('finds options by any words of their name, description or module, best first', () => {
    expect(searchOptions('row height')[0]?.name).toBe('rowHeight');
    expect(searchOptions('rowheight')[0]?.name).toBe('rowHeight');
    expect(searchOptions('row')[0]?.name).toBe('rowHeight');
    expect(searchOptions('pagination').every((o) => /pagination/i.test(o.name + o.description + o.group))).toBe(true);
    expect(searchOptions('zzzz')).toEqual([]);
  });
});

describe('options in a layout', () => {
  it('sets and resets options, checked against their kind', () => {
    const a = applyOp(emptyLayout(), { op: 'options.set', name: 'rowHeight', value: 28 });
    expect(a.options).toEqual({ rowHeight: 28 });
    expect(applyOp(a, { op: 'options.set', name: 'rowHeight', value: 28 })).toBe(a);
    const b = applyOp(a, { op: 'options.set', name: 'getRowHeight', value: 'IF([Qty] > 3000, 36, 28)' });
    expect(diffLayouts(a, b)).toEqual([{ kind: 'added', subject: 'Grid option getRowHeight', detail: '"IF([Qty] > 3000, 36, 28)"' }]);
    expect(applyOp(b, { op: 'options.reset', names: ['rowHeight', 'getRowHeight'] }).options).toBeUndefined();

    expect(optionIssue('rowHeight', '28')).toBe('rowHeight is a number');
    expect(optionIssue('domLayout', 'tall')).toMatch(/one of "normal", "autoHeight", "print"/);
    expect(optionIssue('getRowId', 'x')).toMatch(/set it in code/);
    expect(optionIssue('rowData', [])).toMatch(/set by the app/);
    expect(optionIssue('rowHieght', 28)).toMatch(/no grid option/);
    expect(optionIssue('getRowHeight', 'IF([Qty] >')).toBeTruthy();
    expect(() => applyOp(emptyLayout(), { op: 'options.set', name: 'animateRows', value: 'yes' })).toThrow(/true or false/);
    expect(() => parseLayout({ ...emptyLayout(), options: { getRowId: 1 } })).toThrow();
  });

  it('says what changed in words, for undo', () => {
    const c = new LayoutController();
    c.apply({ op: 'options.set', name: 'animateRows', value: true });
    expect(c.undoLabel).toBe('Grid option animateRows: on');
    c.apply({ op: 'options.reset', names: ['animateRows'] });
    expect(c.undoLabel).toBe('Grid option animateRows reset');
  });
});
