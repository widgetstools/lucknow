import { describe, expect, it } from 'vitest';

import { applyOp, diffLayouts, emptyLayout, explainOp, parseLayout, parseOp, parseSeed, seedLayout, type Layout, type Op } from '../src';

const run = (ops: Op[], from: Layout = emptyLayout()) => ops.reduce(applyOp, from);
const columnName = (id: string) => ({ px: 'Px', qty: 'Qty', filled: 'Filled', side: 'Side' })[id];

describe('live cues on cells', () => {
  it('sets flash, pill colors and the bar’s length without touching the parts, and the other way round', () => {
    const a = run([
      { op: 'cells.setParts', columns: ['px'], parts: ['change', 'value', 'spark'] },
      { op: 'cells.update', columns: ['px'], patch: { flash: 'tick' } },
      { op: 'cells.update', columns: ['side'], patch: { pills: { BUY: 'var(--positive)', SELL: 'var(--negative)' } } },
      { op: 'cells.setParts', columns: ['side'], parts: ['pill'] },
      { op: 'cells.update', columns: ['filled'], patch: { barOf: 'qty' } },
    ]);
    expect(a.columns.px?.cells).toEqual({ parts: ['change', 'value', 'spark'], flash: 'tick' });
    expect(a.columns.side?.cells).toEqual({ pills: { BUY: 'var(--positive)', SELL: 'var(--negative)' }, parts: ['pill'] });
    // Back to the value alone keeps the flash; clearing the flash too drops the settings.
    const b = applyOp(a, { op: 'cells.setParts', columns: ['px'], parts: null });
    expect(b.columns.px?.cells).toEqual({ flash: 'tick' });
    expect(applyOp(b, { op: 'cells.update', columns: ['px'], patch: { flash: null } }).columns.px).toBeUndefined();
    expect(applyOp(a, { op: 'cells.update', columns: ['px'], patch: { flash: 'tick' } })).toBe(a);
    expect(explainOp({ op: 'cells.update', columns: ['filled'], patch: { barOf: 'qty' } }, { columnName })).toBe('Filled: data bar against Qty');
    expect(diffLayouts(emptyLayout(), a, { columnName }).map((d) => d.subject)).toEqual(expect.arrayContaining(['Px cell parts', 'Px cells', 'Side cells']));
  });

  it('checks parts, pill colors and flash from any source', () => {
    expect(() => parseOp({ op: 'cells.setParts', columns: ['side'], parts: ['pill', 'spark'] })).not.toThrow();
    expect(() => parseOp({ op: 'cells.setParts', columns: ['px'], parts: ['bar'] })).toThrow(/value or a pill/);
    expect(() => parseOp({ op: 'cells.update', columns: ['side'], patch: { pills: { BUY: 'url(x)' } } })).toThrow(/CSS color/);
    expect(() => parseLayout({ ...emptyLayout(), columns: { px: { cells: { flash: 'sometimes' } } } })).toThrow();
  });

  it('flashes and marks with a rule, and clears both', () => {
    const rule = { id: 'big', name: 'Big', target: 'cells' as const, columns: ['px'], when: '[Qty] > 1000', style: {} };
    const a = run([
      { op: 'rule.add', rule },
      { op: 'rule.update', id: 'big', patch: { flash: true, mark: 'var(--warning)' } },
    ]);
    expect(a.rules?.[0]).toEqual({ ...rule, flash: true, mark: 'var(--warning)' });
    const b = applyOp(a, { op: 'rule.update', id: 'big', patch: { flash: false, mark: null } });
    expect(b.rules?.[0]).toEqual(rule);
    expect(explainOp({ op: 'rule.update', id: 'big', patch: { flash: true, mark: 'red' } })).toBe('Rule “big”: flashes when a row starts to match, corner mark');
  });

  it('sets a value format with a rule, merges it key by key, and clears it', () => {
    const rule = { id: 'big', name: 'Big', target: 'cells' as const, columns: ['px'], when: '[Qty] > 1000', style: {} };
    const a = run([
      { op: 'rule.add', rule },
      { op: 'rule.update', id: 'big', patch: { format: { scale: 'M', decimals: 2 } } },
      { op: 'rule.update', id: 'big', patch: { format: { decimals: null, suffix: ' big' } } },
    ]);
    expect(a.rules?.[0]?.format).toEqual({ scale: 'M', suffix: ' big' });
    expect(applyOp(a, { op: 'rule.update', id: 'big', patch: { format: null } }).rules?.[0]).toEqual(rule);
    expect(applyOp(a, { op: 'rule.update', id: 'big', patch: { format: { scale: null, suffix: null } } }).rules?.[0]).toEqual(rule);
    expect(explainOp({ op: 'rule.update', id: 'big', patch: { format: null } })).toBe('Rule “big”: column’s own number format');
    // A rule writes numbers; it doesn't color them by sign.
    expect(() => parseOp({ op: 'rule.update', id: 'big', patch: { format: { signColors: true } } })).toThrow();
  });
});

describe('grid theme', () => {
  it('sets density and colors per scheme, merges them, and resets each', () => {
    const a = run([
      { op: 'theme.update', patch: { density: 'compact', colors: { tickUp: { light: '#0a0', dark: '#3f3' } } } },
      { op: 'theme.update', patch: { colors: { tickUp: { dark: '#2e2' }, zebra: { light: '#fafafa' } } } },
    ]);
    expect(a.theme).toEqual({ density: 'compact', colors: { tickUp: { light: '#0a0', dark: '#2e2' }, zebra: { light: '#fafafa' } } });
    expect(applyOp(a, { op: 'theme.update', patch: { density: 'compact' } })).toBe(a);
    const b = applyOp(a, { op: 'theme.update', patch: { density: null, colors: { tickUp: null, zebra: null } } });
    expect(b.theme).toBeUndefined();
    expect(explainOp({ op: 'theme.update', patch: { density: 'comfortable', colors: { zebra: null } } })).toBe('Grid comfortable density and alternate rows color reset');
    expect(diffLayouts(emptyLayout(), a)).toEqual([{ kind: 'added', subject: 'Grid theme', detail: 'compact density, 2 colors set' }]);
    expect(() => parseOp({ op: 'theme.update', patch: { colors: { glow: { light: 'red' } } } })).toThrow();
  });
});

describe('seed layouts', () => {
  it('carry anything a layout can, checked by the layout schema', () => {
    const rule = { id: 'big', name: 'Big', target: 'row', when: '[Qty] > 1000', style: { bold: true }, mark: 'red' };
    const seed = parseSeed({
      seedVersion: 1,
      grids: { g: { layouts: [{ id: 'a', name: 'A', rules: [rule], theme: { density: 'compact' }, options: { rowHeight: 30 } }] } },
    });
    const layout = seedLayout(seed.grids.g!.layouts![0]!);
    expect(layout).toEqual({ schemaVersion: 1, columns: {}, rules: [rule], theme: { density: 'compact' }, options: { rowHeight: 30 } });
    expect(() => parseSeed({ seedVersion: 1, grids: { g: { layouts: [{ id: 'a', name: 'A', glow: true }] } } })).toThrow(/glow/);
    expect(() => parseSeed({ seedVersion: 1, grids: { g: { layouts: [{ id: 'a', name: 'A', theme: { density: 'loose' } }] } } })).toThrow();
  });
});
