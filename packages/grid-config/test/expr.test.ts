import { describe, expect, it } from 'vitest';

import { AggregateEngine, checkExpr, compileExpr, ExprError, parse, tokenize, type CompiledExpr, type ExprColumn } from '../src';

interface Order {
  id: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  price: number;
  notional: number;
  time: number;
}
const columns: ExprColumn[] = [
  { id: 'symbol', name: 'Symbol', type: 'text' },
  { id: 'side', name: 'Side', type: 'text' },
  { id: 'qty', name: 'Qty', type: 'number' },
  { id: 'price', name: 'Price', type: 'number' },
  { id: 'notional', name: 'Notional', type: 'number' },
  { id: 'time', name: 'Time', type: 'date' },
];
const order = (id: string, symbol: string, side: 'BUY' | 'SELL', qty: number, price: number): Order => ({ id, symbol, side, qty, price, notional: qty * price, time: 0 });
const book = [order('1', 'AAPL', 'BUY', 100, 10), order('2', 'AAPL', 'SELL', 300, 10), order('3', 'MSFT', 'SELL', 200, 20), order('4', 'MSFT', 'BUY', 50, 20)];

function compiled(src: string, env: Partial<Parameters<typeof compileExpr<Order>>[1]> = {}): CompiledExpr<Order> {
  const r = compileExpr<Order>(src, { columns, ...env });
  if (!r.ok) throw new Error(r.issues.map((i) => i.message).join('; '));
  return r;
}
const run = (src: string, row: Order = book[0]!) => compiled(src).run(row);

describe('expression syntax', () => {
  it('reads numbers, percents, durations, text, columns and operators', () => {
    expect(tokenize('2% 5s 1.5 "a""b" [@Qty] <> &').map((t) => [t.t, t.num ?? t.v])).toEqual([
      ['num', 0.02],
      ['num', 5000],
      ['num', 1.5],
      ['str', 'a"b'],
      ['col', 'Qty'],
      ['op', '<>'],
      ['op', '&'],
      ['eof', ''],
    ]);
  });

  it('follows spreadsheet precedence', () => {
    expect(run('1 + 2 * 3 ^ 2')).toBe(19);
    expect(run('2 ^ 3 ^ 2')).toBe(512);
    expect(run('NOT 1 > 2 AND 3 > 2')).toBe(true);
    expect(run('1 = 1 OR 1 = 2 AND 1 = 3')).toBe(true);
    expect(run('"a" & 1 + 1')).toBe('a2');
    expect(run('-[Qty] + 1')).toBe(-99);
  });

  it('places syntax mistakes', () => {
    expect(() => parse('[Qty] +')).toThrow('Expression ends too early');
    expect(checkExpr('[Qty] 2', columns).issues[0]).toMatchObject({ from: 6, message: expect.stringContaining('Missing an operator') });
    expect(checkExpr('Qty > 1', columns).issues[0]!.message).toContain('Columns go in brackets: [Qty]');
    expect(checkExpr('"open', columns).issues[0]!.message).toBe('Text needs a closing "');
  });
});

describe('checking', () => {
  it('suggests the column or function meant, with a fix', () => {
    const [miss] = checkExpr('[Notionl] >= 2 * AVERAGE([Notional]) AND [Side] = "SELL"', columns).issues;
    expect(miss).toMatchObject({ from: 0, to: 9, message: 'Unknown column [Notionl]', fix: { label: 'Change to [Notional]', insert: '[Notional]' } });
    expect(checkExpr('SUMM([Qty])', columns).issues[0]!.fix).toEqual({ label: 'Change to SUM', insert: 'SUM' });
  });

  it('knows result types and refuses text in arithmetic', () => {
    expect(checkExpr('[Qty] * [Price]', columns)).toEqual({ type: 'number', issues: [] });
    expect(checkExpr('[Side] = "SELL"', columns).type).toBe('boolean');
    expect(checkExpr('NOW() - [Time]', columns).type).toBe('number');
    expect(checkExpr('[Time] + 1d', columns).type).toBe('date');
    expect(checkExpr('[Side] * 2', columns).issues[0]!.message).toBe('“*” needs a number, not text');
    expect(checkExpr('ROUND([Price], 1, 2)', columns).issues[0]!.message).toBe('ROUND takes 1 to 2 arguments: ROUND(number, [digits])');
    expect(checkExpr('SUM([@Qty])', columns).issues[0]!.message).toBe('SUM must be a column, like [Notional]');
    expect(checkExpr('SUMIF([Symbol], [Symbol], [Qty])', columns).issues[0]!.fix).toEqual({ label: 'Change to [@Symbol]', insert: '[@Symbol]' });
    expect(checkExpr('[Qty] > VISIBLE', columns).issues[0]!.message).toContain('only goes in an aggregate');
  });
});

describe('evaluation', () => {
  it('runs logic, math, text and dates like a spreadsheet', () => {
    expect(run('IF([Side] = "buy", [Qty], -[Qty])')).toBe(100);
    expect(run('IFS([Qty] > 500, "big", [Qty] > 50, "mid")')).toBe('mid');
    expect(run('SWITCH([Symbol], "MSFT", 1, "AAPL", 2, 0)')).toBe(2);
    expect(run('[Symbol] IN ("aapl", "msft") AND [Qty] BETWEEN 50 AND 150 AND [Symbol] LIKE "AA%"')).toBe(true);
    expect(run('[Symbol] NOT IN ("AAPL")')).toBe(false);
    expect(run('ROUND(10 / 3, 2) + MOD(-7, 3) + MAX(1, 5, 3)')).toBe(3.33 + 2 + 5);
    expect(run('LEFT([Symbol], 2) & LOWER(RIGHT([Symbol], 2)) & LEN(TRIM("  x "))')).toBe('AApl1');
    expect(run('TEXT(1234.5, "#,##0.00") & " " & TEXT(0.125, "0.0%")')).toBe('1,234.50 12.5%');
    expect(run('CONTAINS([Symbol], "ap") AND FIND("P", [Symbol]) = 3')).toBe(true);
    expect(run('YEAR(DATE(2026, 12, 4)) * 100 + MONTH(DATE(2026, 12, 4))')).toBe(202612);
    expect(run('DATEDIFF(DATE(2026, 1, 1), DATE(2026, 1, 3), "h")')).toBe(48);
    expect(run('ISBLANK("") AND NOT ISBLANK([Qty])')).toBe(true);
  });

  it('returns spreadsheet errors, which IFERROR catches', () => {
    expect(run('[Qty] / 0')).toBeInstanceOf(ExprError);
    expect(String(run('[Qty] / 0'))).toBe('#DIV/0!');
    expect(run('IFERROR([Qty] / 0, -1)')).toBe(-1);
    expect(String(run('IFS(FALSE, 1)'))).toBe('#N/A');
  });

  it('reads the clock and row facts through the environment', () => {
    const now = () => 10 * 60_000;
    const age = compiled('AGE([Time]) > 5m', { now });
    expect(age.volatile).toBe(true);
    expect(age.run(book[0]!)).toBe(true);
    const r = compiled('ROW_INDEX() & IS_SELECTED() & CHANGE([Price]) & UPDATED_WITHIN([Price], 5s)', {
      now,
      row: { index: () => 4, selected: () => true, previous: () => 8, updatedAt: () => now() - 1000 },
    });
    expect(r.run(book[0]!)).toBe('5TRUE2TRUE');
    expect(r.columns).toEqual(['price']);
  });
});

describe('aggregates', () => {
  function engine() {
    const rows = book.map((o) => ({ ...o }));
    const e = new AggregateEngine<Order>({ id: (r) => r.id, value: (c, r) => r[c as keyof Order], maxStaleMs: 0 });
    e.load(rows);
    return { e, rows, c: (src: string) => compiled(src, { aggregates: e }) };
  }

  it('totals the book, per row with [@Column], and follows transactions by delta', () => {
    const { e, rows, c } = engine();
    const share = c('[Notional] / SUM([Notional])');
    expect(share.aggregates).toHaveLength(1);
    expect(share.run(rows[0]!)).toBeCloseTo(1000 / 9000);
    const bySymbol = c('SUMIF([Symbol], [@Symbol], [Notional])');
    expect(bySymbol.run(rows[0]!)).toBe(4000);
    expect(bySymbol.run(rows[2]!)).toBe(5000);
    expect(c('COUNTIFS([Side], "SELL", [Qty], ">=250")').run(rows[0]!)).toBe(1);
    expect(c('SUMIFS([Qty], [Symbol], [@Symbol], [Side], "buy")').run(rows[3]!)).toBe(50);
    expect(c('AVERAGEIF([Symbol], "MS*", [Price])').run(rows[0]!)).toBe(20);

    // An update changes the totals by its own delta; unrelated aggregates don't change.
    const untouched = c('COUNT([Price])');
    rows[0]!.notional = 2000;
    const changed = e.apply({ update: [rows[0]!] });
    expect(changed.size).toBe(2);
    expect(share.run(rows[0]!)).toBeCloseTo(2000 / 10000);
    expect(bySymbol.run(rows[1]!)).toBe(5000);
    expect(untouched.run(rows[0]!)).toBe(4);

    e.apply({ remove: [rows[2]!], add: [order('5', 'TSLA', 'BUY', 10, 100)] });
    expect(bySymbol.run(rows[3]!)).toBe(1000);
    expect(c('COUNTA([Symbol])').run(rows[0]!)).toBe(4);
  });

  it('keeps MIN and MAX when the extreme leaves, and ranks, medians and percentiles', () => {
    const { e, rows, c } = engine();
    const max = c('MAX([Qty])');
    expect(max.run(rows[0]!)).toBe(300);
    e.apply({ remove: [rows[1]!] });
    expect(max.run(rows[0]!)).toBe(200);
    expect(c('MIN([Qty], VISIBLE)').run(rows[0]!)).toBe(0);
    e.loadVisible([rows[0]!, rows[3]!]);
    expect(c('MIN([Qty], VISIBLE)').run(rows[0]!)).toBe(50);
    expect(c('MEDIAN([Qty])').run(rows[0]!)).toBe(100);
    expect(c('PERCENTILE([Qty], 0.5)').run(rows[0]!)).toBe(100);
    expect(c('RANK([@Qty], [Qty])').run(rows[2]!)).toBe(1);
    expect(c('RANK([@Qty], [Qty])').run(rows[3]!)).toBe(3);
    expect(c('ROUND(STDEV([Price]), 4)').run(rows[0]!)).toBe(5.7735);
    // Scalar MIN and MAX still work on values.
    expect(c('MAX([Qty], [@Price])').run(rows[0]!)).toBe(100);
  });

  it('without the grid, aggregates are #N/A', () => {
    expect(String(run('SUM([Qty])'))).toBe('#N/A');
  });

  it('evaluates 20 rules and 5 calculated columns over 50,000 rows quickly', () => {
    const rows = Array.from({ length: 50_000 }, (_, i) => order(String(i), ['AAPL', 'MSFT', 'TSLA', 'AMZN'][i % 4]!, i % 3 ? 'BUY' : 'SELL', (i % 97) * 10, 10 + (i % 13)));
    const e = new AggregateEngine<Order>({ id: (r) => r.id, value: (c, r) => r[c as keyof Order] });
    let t = Date.now();
    e.load(rows);
    const rules = Array.from({ length: 20 }, (_, i) => compiled(`[Notional] >= ${i} * AVERAGE([Notional]) / 10 AND [Side] = "SELL" OR [Qty] > ${i * 40}`, { aggregates: e }));
    const calcs = ['[Qty] * [Price]', '[Notional] / SUM([Notional])', 'SUMIF([Symbol], [@Symbol], [Notional])', 'IF([Side] = "SELL", -1, 1) * [Qty]', 'RANK([@Notional], [Notional])'].map((s) =>
      compiled(s, { aggregates: e }),
    );
    for (const row of rows) {
      for (const r of rules) r.run(row);
      for (const c of calcs) c.run(row);
    }
    const full = Date.now() - t;
    // A batch of 500 updates costs its own rows, not the book.
    const batch = rows.slice(0, 500).map((r) => ({ ...r, qty: r.qty + 1, notional: r.notional + 10 }));
    t = Date.now();
    e.apply({ update: batch });
    const delta = Date.now() - t;
    expect(full).toBeLessThan(1500);
    expect(delta).toBeLessThan(10);
  });
});
