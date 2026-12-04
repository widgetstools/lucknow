import { describe, expect, it } from 'vitest';

import { applyOp, diffLayouts, emptyLayout, explainOp, filterModelText, parseFilterText, parseLayout, parseOp } from '../src';

const today = new Date(2026, 11, 4); // Friday 4 December 2026
const model = (text: string, kind: 'number' | 'date' = 'number') => {
  const r = parseFilterText(text, kind, today);
  return 'model' in r ? r.model : r.error;
};
const range = (kind: 'number' | 'date', a: unknown, b: unknown) =>
  kind === 'number'
    ? {
        filterType: 'number',
        operator: 'AND',
        conditions: [
          { filterType: 'number', type: 'greaterThanOrEqual', filter: a },
          { filterType: 'number', type: 'lessThanOrEqual', filter: b },
        ],
      }
    : {
        filterType: 'date',
        operator: 'AND',
        conditions: [
          { filterType: 'date', type: 'greaterThan', dateFrom: `${a} 00:00:00`, dateTo: null },
          { filterType: 'date', type: 'lessThan', dateFrom: `${b} 00:00:00`, dateTo: null },
        ],
      };

describe('typed filters', () => {
  it('reads numbers: comparisons, ranges, shorthand', () => {
    expect(model('>100')).toEqual({ filterType: 'number', type: 'greaterThan', filter: 100 });
    expect(model('>= 1.5k')).toEqual({ filterType: 'number', type: 'greaterThanOrEqual', filter: 1500 });
    expect(model('!=5')).toEqual({ filterType: 'number', type: 'notEqual', filter: 5 });
    expect(model('42')).toEqual({ filterType: 'number', type: 'equals', filter: 42 });
    expect(model('100-150')).toEqual(range('number', 100, 150));
    expect(model('150..100')).toEqual(range('number', 100, 150));
    expect(model('-5..5')).toEqual(range('number', -5, 5));
    expect(model('')).toBeNull();
    expect(model('>abc')).toMatch(/not a number/);
    expect(model('lots')).toMatch(/Type a number/);
  });

  it('reads dates: days, periods, quarters, months and relative periods, both ends included', () => {
    expect(model('2025-03-14', 'date')).toEqual({ filterType: 'date', type: 'equals', dateFrom: '2025-03-14 00:00:00', dateTo: null });
    expect(model('Q1 2025', 'date')).toEqual(range('date', '2024-12-31', '2025-04-01'));
    expect(model('2025 q4', 'date')).toEqual(range('date', '2025-09-30', '2026-01-01'));
    expect(model('Mar 2025', 'date')).toEqual(range('date', '2025-02-28', '2025-04-01'));
    expect(model('2024-02', 'date')).toEqual(range('date', '2024-01-31', '2024-03-01'));
    expect(model('2025', 'date')).toEqual(range('date', '2024-12-31', '2026-01-01'));
    expect(model('last 6 months', 'date')).toEqual(range('date', '2026-06-03', '2026-12-05'));
    expect(model('this week', 'date')).toEqual(range('date', '2026-11-29', '2026-12-07'));
    expect(model('today', 'date')).toEqual({ filterType: 'date', type: 'equals', dateFrom: '2026-12-04 00:00:00', dateTo: null });
    expect(model('>Q1 2025', 'date')).toEqual({ filterType: 'date', type: 'greaterThan', dateFrom: '2025-03-31 00:00:00', dateTo: null });
    expect(model('<2025', 'date')).toEqual({ filterType: 'date', type: 'lessThan', dateFrom: '2025-01-01 00:00:00', dateTo: null });
    expect(model('2025-01-01..2025-01-31', 'date')).toEqual(range('date', '2024-12-31', '2025-02-01'));
    expect(model('2025-02-30', 'date')).toMatch(/Type a date/);
  });

  it('writes a model back as text', () => {
    for (const t of ['>100', '<=5', '42', '100..150']) expect(filterModelText(model(t) as never)).toBe(t);
    expect(filterModelText(model('Q1 2025', 'date') as never)).toBe('2025-01-01..2025-03-31');
    expect(filterModelText(model('>2025-01-01', 'date') as never)).toBe('>2025-01-01');
    expect(filterModelText(null)).toBe('');
    expect(filterModelText({ filterType: 'number', type: 'blank' })).toBeUndefined();
  });
});

describe('views and row rules', () => {
  const open = { id: 'open', name: 'Open orders', when: '[Status] = "NEW"' };

  it('saves, replaces and deletes filters', () => {
    const a = applyOp(emptyLayout(), parseOp({ op: 'view.save', view: open }));
    expect(a.views).toEqual([open]);
    expect(applyOp(a, { op: 'view.save', view: open })).toBe(a);
    const b = applyOp(a, { op: 'view.save', view: { ...open, name: 'Working' } });
    expect(b.views?.[0]?.name).toBe('Working');
    expect(applyOp(b, { op: 'view.remove', id: 'open' }).views).toBeUndefined();
    expect(explainOp({ op: 'view.save', view: open })).toBe('Filter “Open orders” saved');
    expect(diffLayouts(emptyLayout(), a)[0]).toMatchObject({ kind: 'added', subject: 'Filter “Open orders”' });
    expect(() => parseOp({ op: 'view.save', view: { ...open, when: '[Status] =' } })).toThrow();
    expect(() => parseLayout({ ...emptyLayout(), views: [open, open] })).toThrow(/once/);
  });

  it('takes rules that leave rows out or delete them', () => {
    const rule = { id: 'rule-1', name: 'Hide cancelled', target: 'exclude', when: '[Status] = "CANCELLED"', style: {} };
    const a = applyOp(emptyLayout(), parseOp({ op: 'rule.add', rule }));
    expect(a.rules?.[0]?.target).toBe('exclude');
    expect(explainOp({ op: 'rule.update', id: 'rule-1', patch: { target: 'delete' } })).toMatch(/deletes rows as they start to match/);
  });
});

describe('column filters as a condition', () => {
  it('turns set, number, text and combined filters into one expression, and lists what it cannot', async () => {
    const { filterModelExpression, expressionSchema } = await import('../src');
    const names: Record<string, string> = { status: 'Status', qty: 'Qty', account: 'Account', time: 'Time' };
    const r = filterModelExpression(
      {
        status: { filterType: 'set', values: ['NEW', 'PARTIALLY_FILLED', 'say "hi"'] },
        qty: {
          filterType: 'number',
          operator: 'AND',
          conditions: [
            { filterType: 'number', type: 'greaterThan', filter: 100 },
            { filterType: 'number', type: 'inRange', filter: 1, filterTo: 9 },
          ],
        },
        account: { filterType: 'text', type: 'startsWith', filter: 'ACC' },
        time: { filterType: 'date', type: 'equals', dateFrom: '2025-01-01 00:00:00' },
      },
      (id) => names[id]!,
    );
    expect(r.when).toBe('[Status] IN ("NEW", "PARTIALLY_FILLED", "say ""hi""") AND ([Qty] > 100 AND ([Qty] > 1 AND [Qty] < 9)) AND LEFT(LOWER([Account]), 3) = "acc"');
    expect(r.skipped).toEqual(['time']);
    expect(() => expressionSchema.parse(r.when)).not.toThrow();
  });
});

describe('row links and alert delivery', () => {
  const base = emptyLayout();

  it('saves a link to another grid, and takes it off', () => {
    const link = { grid: 'orders', match: [{ column: 'orderId', from: 'orderId' }], empty: 'none' as const };
    const op = parseOp({ op: 'link.set', link });
    const linked = applyOp(base, op);
    expect(linked.link).toEqual(link);
    expect(explainOp(op)).toBe('Follows rows of “orders”');
    expect(diffLayouts(base, linked)[0]).toMatchObject({ kind: 'added', subject: 'Linked grid', detail: 'orders: orderId = orderId' });
    expect(applyOp(linked, parseOp({ op: 'link.set', link: null })).link).toBeUndefined();
    expect(parseLayout(JSON.parse(JSON.stringify(linked))).link).toEqual(link);
    expect(() => parseOp({ op: 'link.set', link: { grid: 'orders', match: [] } })).toThrow();
  });

  it('limits alert toasts', () => {
    const op = parseOp({ op: 'alert.limit', limit: 3 });
    const limited = applyOp(base, op);
    expect(limited.alertLimit).toBe(3);
    expect(explainOp(op)).toBe('At most 3 alert toasts every 10 seconds');
    expect(applyOp(limited, parseOp({ op: 'alert.limit', limit: null })).alertLimit).toBeUndefined();
    expect(() => parseOp({ op: 'alert.limit', limit: 0 })).toThrow();
  });
});
