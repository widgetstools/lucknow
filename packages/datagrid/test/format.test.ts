import { describe, expect, it, vi } from 'vitest';

import { FormatStore, formatCss, formatNumber, formatTick32 } from '../src/format';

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

describe('formatCss', () => {
  it('writes weight, family, case and dashed borders on chosen sides', () => {
    const store = new FormatStore();
    store.update('qty', { weight: 600, fontFamily: 'mono', textCase: 'upper', border: ['top', 'bottom'], borderWidth: 2, borderStyle: 'dashed', borderColor: '#f00' });
    store.updateHeader('qty', { border: 'all' });
    const css = formatCss(store, 's');
    expect(css).toContain('font-weight: 600; font-family: var(--wt-font-mono, ui-monospace, monospace); text-transform: uppercase');
    expect(css).toContain('border-top: 2px dashed #f00; border-bottom: 2px dashed #f00 }');
    expect(css).toContain('.ag-header-cell[col-id="qty"]::before {');
  });

  it('styles headers apart from cells, and adds sign-color rules', () => {
    const store = new FormatStore();
    store.updateHeader('qty', { align: 'right', bold: true });
    store.update('pnl', { signColors: true, border: 'left', fontSize: 14 });
    const css = formatCss(store, 's');
    expect(css).toContain('[data-wt-grid="s"] .ag-header-cell[col-id="qty"] .ag-header-cell-label { flex-direction: row-reverse; justify-content: flex-start }');
    expect(css).toContain('.ag-header-cell[col-id="qty"] .ag-header-cell-text { font-weight: 700 }');
    expect(css).toContain('.ag-cell[col-id="pnl"] { font-size: 14px }');
    expect(css).toContain('.ag-cell[col-id="pnl"]::after { content: \'\'; position: absolute; inset: 0; pointer-events: none; border-left: 1px solid');
    expect(css).toContain('.ag-cell[col-id="pnl"].wt-fmt-neg { color: var(--negative');
  });


  it('writes one scoped rule per column with text styles, and none for number-only formats', () => {
    const store = new FormatStore();
    store.update('price', { bold: true, align: 'right' });
    store.update('notional', { italic: true });
    store.update('qty', { decimals: 1 });
    expect(formatCss(store, ':r1:').split('\n')).toEqual([
      '[data-wt-grid=":r1:"] .ag-cell[col-id="price"] { font-weight: 700; text-align: right; justify-content: flex-end }',
      '[data-wt-grid=":r1:"] .ag-cell[col-id="notional"] { font-style: italic }',
    ]);
  });

  it('escapes quotes in column ids', () => {
    const store = new FormatStore();
    store.update('a"b', { bold: true });
    expect(formatCss(store, 's')).toContain('[col-id="a\\"b"]');
  });
});
