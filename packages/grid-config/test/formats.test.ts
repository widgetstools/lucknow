import { describe, expect, it } from 'vitest';

import {
  applyOp,
  changedColumns,
  codeIssue,
  diffLayouts,
  emptyLayout,
  excelFormat,
  explainOp,
  formatCode,
  formatDuration,
  formatNumber,
  formatTicks,
  formatValue,
  parseLayout,
  parseOp,
  resolveFormat,
  type Layout,
  type Op,
} from '../src';

const run = (ops: Op[], from: Layout = emptyLayout()) => ops.reduce(applyOp, from);

describe('Excel format codes', () => {
  it('writes numbers by section, with separators, scale, percent, exponents and text', () => {
    const code = '#,##0.00;[Red](#,##0.00);"-"';
    expect(formatCode(1234.5, code)).toEqual({ text: '1,234.50', color: undefined });
    expect(formatCode(-1234.5, code)).toEqual({ text: '(1,234.50)', color: 'var(--negative, #dc2626)' });
    expect(formatCode(0, code).text).toBe('-');
    expect(formatCode(1_250_000, '#,##0.0,,"M"').text).toBe('1.3M');
    expect(formatCode(0.1234, '0.0%').text).toBe('12.3%');
    expect(formatCode(12345, '0.00E+00').text).toBe('1.23E+04');
    expect(formatCode(-3, '0').text).toBe('-3');
    expect(formatCode(7, '[$€-407] 0.00').text).toBe('€ 7.00');
    expect(formatCode('n/a', '0;0;0;"text: "@').text).toBe('text: n/a');
  });

  it('writes dates and times from dates, ISO strings, times of day and epoch milliseconds', () => {
    const d = new Date(2026, 11, 4, 15, 7, 9, 45);
    expect(formatCode(d, 'yyyy-mm-dd hh:mm:ss').text).toBe('2026-12-04 15:07:09');
    expect(formatCode(d, 'dd-mmm-yy').text).toBe('04-Dec-26');
    expect(formatCode(d, 'dddd, d mmmm yyyy').text).toBe('Friday, 4 December 2026');
    expect(formatCode(d, 'h:mm AM/PM').text).toBe('3:07 PM');
    expect(formatCode(d.getTime(), 'mm/dd/yyyy').text).toBe('12/04/2026');
    expect(formatCode('14:30:00.088', 'hh:mm:ss.000').text).toBe('14:30:00.088');
    expect(formatCode('2026-12-04', 'dd/mm/yyyy').text).toBe('04/12/2026');
    expect(formatCode('soon', 'yyyy').text).toBe('soon');
  });

  it('says why a code cannot be read', () => {
    expect(codeIssue('0.00')).toBeUndefined();
    expect(codeIssue('"open')).toMatch(/quote/);
    expect(codeIssue('[Glow]0')).toMatch(/Unknown \[Glow\]/);
    expect(codeIssue('0;0;0;0;0')).toMatch(/four sections/);
  });
});

describe('number styles', () => {
  it('writes finer bond ticks, durations, any currency and accounting', () => {
    expect(formatTicks(99.515625, 2)).toBe('99-16+');
    expect(formatTicks(99 + 16.25 / 32, 4)).toBe('99-162');
    expect(formatTicks(99 + 16.375 / 32, 8)).toBe('99-163');
    expect(formatTicks(99.999, 2)).toBe('100-00');
    expect(formatNumber(99 + 16.75 / 32, { numberStyle: 'tick128' })).toBe('99-166');
    expect(formatDuration(3723.5, 1)).toBe('1:02:03.5');
    expect(formatNumber(-59, { numberStyle: 'duration' })).toBe('-0:00:59');
    expect(formatNumber(1234.5, { numberStyle: 'currency', currency: 'EUR' })).toBe('€1,234.50');
    expect(formatNumber(1234.5, { numberStyle: 'currency', currency: 'JPY' })).toBe('¥1,235');
    expect(formatNumber(-1234.5, { numberStyle: 'accounting' })).toBe('($1,234.50)');
    expect(formatNumber(-1234.5, { numberStyle: 'accounting', negative: 'parens' })).toBe('($1,234.50)');
    // A code wins over everything else, for any value.
    expect(formatValue(1.5, { numberStyle: 'percent', code: '0.0' })).toBe('1.5');
    expect(formatValue('x', { decimals: 2 })).toBeUndefined();
  });

  it('checks currencies and codes in a format', () => {
    expect(() => parseOp({ op: 'format.update', columns: ['px'], patch: { currency: 'eur' } })).toThrow(/three-letter/);
    expect(() => parseOp({ op: 'format.update', columns: ['px'], patch: { currency: 'EUR', code: 'dd-mmm-yyyy' } })).not.toThrow();
    expect(() => parseOp({ op: 'format.update', columns: ['px'], patch: { code: '[Glow]0' } })).toThrow(/Glow/);
    expect(explainOp({ op: 'format.update', columns: ['px'], patch: { numberStyle: 'accounting', currency: 'GBP' } })).toBe('Px: accounting format, in GBP');
  });

  it('gives Excel a code for what it can write, and the text for the rest', () => {
    expect(excelFormat({ numberStyle: 'number', decimals: 2, thousands: true })).toEqual({ code: '#,##0.00' });
    expect(excelFormat({ numberStyle: 'currency', currency: 'EUR', decimals: 0 })).toEqual({ code: '"€"#,##0' });
    expect(excelFormat({ numberStyle: 'accounting' })).toEqual({ code: '"$"#,##0.00;("$"#,##0.00)' });
    expect(excelFormat({ numberStyle: 'number', decimals: 1, scale: 'M', signColors: true })).toEqual({ code: '[Color10]0.0,,"M";[Red]-0.0,,"M";0.0,,"M"' });
    expect(excelFormat({ numberStyle: 'percent' })).toEqual({ code: '#,##0.00%' });
    expect(excelFormat({ numberStyle: 'bps', decimals: 1 })).toEqual({ code: '#,##0.0" bp"', factor: 10_000 });
    expect(excelFormat({ numberStyle: 'duration' })).toEqual({ code: '[h]:mm:ss', factor: 1 / 86_400 });
    expect(excelFormat({ code: 'dd-mmm-yyyy' })).toEqual({ code: 'dd-mmm-yyyy', date: true });
    expect(excelFormat({ numberStyle: 'tick32' })).toBeUndefined();
    expect(excelFormat({ thousands: true })).toBeUndefined();
    expect(excelFormat({ bold: true })).toEqual({ code: 'General' });
  });
});

describe('format templates', () => {
  const house = { id: 'house', name: 'House price', format: { numberStyle: 'number' as const, decimals: 4, color: 'red', header: { bold: true } } };

  it('saves a template and stacks it with others under the column’s own format', () => {
    const a = run([
      { op: 'template.save', ...house },
      { op: 'format.addTemplate', columns: ['px', 'bid'], template: 'price' },
      { op: 'format.addTemplate', columns: ['px'], template: 'house' },
      { op: 'format.update', columns: ['px'], patch: { color: 'blue' } },
    ]);
    expect(a.columns.px?.templates).toEqual(['price', 'house']);
    // Built-in price (right, 2 decimals, separators), then house (4 decimals, red), then the column's own blue.
    expect(resolveFormat(a, 'px')).toEqual({ align: 'right', numberStyle: 'number', decimals: 4, thousands: true, color: 'blue', header: { bold: true } });
    expect(resolveFormat(a, 'bid')).toEqual({ align: 'right', numberStyle: 'number', decimals: 2, thousands: true });
    expect(resolveFormat(a, 'px')).toBe(resolveFormat(a, 'px'));
    // Added again, a template moves to the top of the stack; an unknown one is left out.
    expect(applyOp(a, { op: 'format.addTemplate', columns: ['px'], template: 'price' }).columns.px?.templates).toEqual(['house', 'price']);
    expect(applyOp(a, { op: 'format.addTemplate', columns: ['px'], template: 'nope' })).toBe(a);
    expect(explainOp({ op: 'format.addTemplate', columns: ['px'], template: 'price' })).toBe('Px: Price template added');
  });

  it('repaints every column using a changed template, and deleting one takes it off them', () => {
    const a = run([
      { op: 'template.save', ...house },
      { op: 'format.addTemplate', columns: ['px', 'bid'], template: 'house' },
      { op: 'format.addTemplate', columns: ['qty'], template: 'quantity' },
    ]);
    const b = applyOp(a, { op: 'template.save', ...house, format: { decimals: 6 } });
    expect(changedColumns(a, b).sort()).toEqual(['bid', 'px']);
    expect(resolveFormat(b, 'px')).toEqual({ decimals: 6 });
    const c = applyOp(b, { op: 'template.remove', id: 'house' });
    expect(c.templates).toBeUndefined();
    expect(c.columns.px).toBeUndefined();
    expect(c.columns.qty?.templates).toEqual(['quantity']);
    expect(applyOp(a, { op: 'format.removeTemplate', columns: ['px'], template: 'house' }).columns.px).toBeUndefined();
    expect(applyOp(a, { op: 'format.clearAll' }).columns).toEqual({});
    expect(diffLayouts(emptyLayout(), a).map((d) => d.subject)).toEqual(expect.arrayContaining(['px templates', 'Template “House price”']));
  });

  it('checks templates in a layout', () => {
    expect(() => parseLayout({ ...emptyLayout(), templates: { 'a b': house } })).toThrow();
    expect(() => parseLayout({ ...emptyLayout(), columns: { px: { templates: ['price', 'price'] } } })).toThrow(/once/);
    expect(parseLayout({ ...emptyLayout(), templates: { house: { name: 'House', format: {} } }, columns: { px: { templates: ['house'] } } }).columns.px?.templates).toEqual(['house']);
  });
});
