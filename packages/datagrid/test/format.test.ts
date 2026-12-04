import { describe, expect, it, vi } from 'vitest';

import { FormatStore, cellClassesOf, cellStyleOf, formatNumber, formatTick32, headerClassesOf, headerStyleOf } from '../src/format';

describe('FormatStore', () => {
  it('merges patches, drops unset keys and says which columns changed', () => {
    const store = new FormatStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.update('price', { bold: true, decimals: 2 });
    store.update('price', { bold: false });
    expect(store.get('price')).toEqual({ decimals: 2 });
    store.update('price', { decimals: undefined });
    expect(store.get('price')).toBeUndefined();
    expect(listener).toHaveBeenCalledTimes(3);
    expect(listener.mock.lastCall?.[0].columns).toEqual(['price']);
    expect(store.getVersion()).toBe(3);
  });

  it('changes many columns in one undo step, with a label in plain words', () => {
    const store = new FormatStore();
    store.layout.columnName = (id) => ({ price: 'Price', qty: 'Qty' })[id];
    store.update(['price', 'qty'], { bold: true });
    expect(store.layout.undoLabel).toBe('Price and Qty: bold');
    store.layout.undo();
    expect([...store.entries()]).toEqual([]);
    store.layout.redo();
    expect(store.get('qty')).toEqual({ bold: true });
  });

  it('keeps header formats apart and drops an empty header', () => {
    const store = new FormatStore();
    store.updateHeader('qty', { bold: true });
    expect(store.get('qty')).toEqual({ header: { bold: true } });
    store.updateHeader('qty', { bold: false });
    expect(store.get('qty')).toBeUndefined();
  });

  it('clear only notifies when there was a format', () => {
    const store = new FormatStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.clear('qty');
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('formatNumber', () => {
  it('applies decimals and the thousands separator', () => {
    expect(formatNumber(1234.5, { decimals: 2, thousands: true })).toBe((1234.5).toLocaleString(undefined, { minimumFractionDigits: 2 }));
    expect(formatNumber(1234.5, { decimals: 0 })).toBe('1235');
  });
});

describe('number styles', () => {
  it('writes bond prices in 32nds, with + for a half', () => {
    expect(formatTick32(99.5)).toBe('99-16');
    expect(formatTick32(99.515625)).toBe('99-16+');
    expect(formatTick32(100.03125)).toBe('100-01');
    expect(formatTick32(99.999)).toBe('100-00');
  });

  it('writes currency, percent and basis points', () => {
    expect(formatNumber(1234.5, { numberStyle: 'currency' })).toBe(new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(1234.5));
    expect(formatNumber(0.1234, { numberStyle: 'percent', decimals: 1 })).toBe(new Intl.NumberFormat(undefined, { style: 'percent', minimumFractionDigits: 1 }).format(0.1234));
    expect(formatNumber(0.0125, { numberStyle: 'bps' })).toBe('125 bp');
  });
});

describe('richer number formats', () => {
  it('scales, wraps negatives in parentheses and adds a prefix and suffix', () => {
    expect(formatNumber(-1_250_000, { decimals: 2, scale: 'M', negative: 'parens' })).toBe('(1.25M)');
    expect(formatNumber(3_400, { numberStyle: 'currency', decimals: 1, scale: 'K' })).toBe('$3.4K');
    expect(formatNumber(12, { decimals: 0, prefix: '~', suffix: ' bp' })).toBe('~12 bp');
  });
});

describe('inline styles and classes', () => {
  it('writes weight, family, case and dashed borders on chosen sides', () => {
    const s = cellStyleOf({ weight: 600, fontFamily: 'mono', textCase: 'upper', border: ['top', 'bottom'], borderWidth: 2, borderStyle: 'dashed', borderColor: '#f00' }, 1);
    expect(s).toMatchObject({ fontWeight: '600', fontFamily: 'var(--wt-font-mono, ui-monospace, monospace)', textTransform: 'uppercase' });
    expect(s).toMatchObject({ '--wt-bt': '2px dashed #f00', '--wt-bb': '2px dashed #f00', '--wt-bl': '', '--wt-br': '' });
    expect(cellClassesOf({ border: 'left' })).toEqual(['wt-dg-bordered']);
    expect(cellClassesOf({ bold: true })).toEqual([]);
  });

  it('names every key it manages, so a cleared format clears the cell', () => {
    const cleared = cellStyleOf(undefined, 1);
    expect(Object.values(cleared).every((v) => v === '')).toBe(true);
    expect(Object.keys(cleared)).toEqual(Object.keys(cellStyleOf({ bold: true, align: 'right' }, 1)));
    expect(cellStyleOf({ bold: true, align: 'right' }, 1)).toMatchObject({ fontWeight: '700', textAlign: 'right', justifyContent: 'flex-end' });
  });

  it('colors numbers by sign, over the column color', () => {
    const f = { signColors: true, color: '#123' };
    expect(cellStyleOf(f, -2).color).toBe('var(--negative, #dc2626)');
    expect(cellStyleOf(f, 3).color).toBe('var(--positive, #16a34a)');
    expect(cellStyleOf(f, 0).color).toBe('#123');
    expect(cellStyleOf(f, 'x').color).toBe('#123');
  });

  it('styles headers with flag classes for the label and alignment', () => {
    expect(headerClassesOf({ align: 'right', bold: true, italic: true, border: 'all' })).toEqual([
      'wt-dg-h-weight',
      'wt-dg-h-italic',
      'wt-dg-h-right',
      'wt-dg-bordered',
    ]);
    expect(headerStyleOf({ bold: true })).toMatchObject({ fontWeight: '700', '--wt-h-weight': '700' });
    expect(headerStyleOf(undefined)['--wt-h-weight']).toBe('');
  });
});
