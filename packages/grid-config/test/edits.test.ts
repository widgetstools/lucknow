import { describe, expect, it } from 'vitest';

import { applyEdit, applyOp, describeEdit, diffLayouts, emptyLayout, explainOp, parseAmount, parseLayout, parseOp } from '../src';

describe('bulk edits', () => {
  it('reads amounts as typed, with k/M/B shorthand', () => {
    expect(parseAmount('12.5')).toBe(12.5);
    expect(parseAmount('-3')).toBe(-3);
    expect(parseAmount('1,250')).toBe(1250);
    expect(parseAmount('1.5k')).toBe(1500);
    expect(parseAmount(' 2M ')).toBe(2_000_000);
    expect(parseAmount('1b')).toBe(1e9);
    expect(parseAmount('1.5k', false)).toBeUndefined();
    expect(parseAmount('abc')).toBeUndefined();
    expect(parseAmount('')).toBeUndefined();
  });

  it('works out each cell, without float noise, and says why a cell is refused', () => {
    expect(applyEdit('multiply', 101.2, 1.01)).toEqual({ value: 102.212 });
    expect(applyEdit('add', 0.1, 0.2)).toEqual({ value: 0.3 });
    expect(applyEdit('subtract', 10, 2.5)).toEqual({ value: 7.5 });
    expect(applyEdit('divide', 10, 4)).toEqual({ value: 2.5 });
    expect(applyEdit('divide', 10, 0)).toEqual({ refused: 'divide by zero' });
    expect(applyEdit('add', 'n/a', 1)).toEqual({ refused: 'not a number' });
    expect(applyEdit('set', 'Open', 'Filled')).toEqual({ value: 'Filled' });
    expect(applyEdit('set', 5, 'x')).toEqual({ refused: 'not a number' });
    expect(describeEdit('multiply', 1.01)).toBe('× 1.01');
    expect(describeEdit('add', 1000)).toBe('+ 1,000');
    expect(describeEdit('set', 'Buy')).toBe('= “Buy”');
  });

  it('keeps edit keys and the confirm threshold in the layout', () => {
    const plus = { id: 'k-plus-px', key: '+', op: 'add' as const, value: 0.01, columns: ['px'] };
    const a = [
      { op: 'edit.saveKey', key: plus },
      { op: 'edit.saveKey', key: { id: 'k-H-all', key: 'H', op: 'multiply', value: 100 } },
      { op: 'edit.update', patch: { confirmAbove: 200 } },
    ].reduce((l, op) => applyOp(l, parseOp(op)), emptyLayout());
    expect(a.edit).toEqual({ keys: [plus, { id: 'k-H-all', key: 'H', op: 'multiply', value: 100 }], confirmAbove: 200 });
    // Saving the same id replaces it; removing the last key and resetting leaves no edit settings.
    const b = applyOp(a, { op: 'edit.saveKey', key: { ...plus, value: 0.05 } });
    expect(b.edit?.keys?.[0]?.value).toBe(0.05);
    const c = [
      { op: 'edit.removeKey', id: 'k-plus-px' },
      { op: 'edit.removeKey', id: 'k-H-all' },
      { op: 'edit.update', patch: { confirmAbove: null } },
    ].reduce((l, op) => applyOp(l, parseOp(op)), b);
    expect(c.edit).toBeUndefined();
    expect(applyOp(c, { op: 'edit.removeKey', id: 'nope' })).toBe(c);
    expect(explainOp({ op: 'edit.saveKey', key: plus })).toBe('+ key: + 0.01 on px');
    expect(explainOp({ op: 'edit.update', patch: { confirmAbove: 200 } })).toBe('Bulk edits ask above 200 cells');
    expect(diffLayouts(emptyLayout(), a).find((d) => d.subject === 'Bulk edits')?.detail).toBe('asks above 200 cells, 2 keys');
    expect(() => parseOp({ op: 'edit.saveKey', key: { ...plus, key: 'h' } })).toThrow(/capital/);
    expect(() => parseLayout({ ...emptyLayout(), edit: { keys: [plus, plus] } })).toThrow(/once/);
  });
});
