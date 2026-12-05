/**
 * The grid every evaluation request is asked about: an order blotter like the demo's, with a rule,
 * an alert and a saved filter already in its layout, and Account held back by the app.
 */
import type { AssistantColumn, AssistantContext, Layout } from '@widgetstools/grid-config';

export type Row = Record<string, string | number>;

const SYMBOLS = ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'KO', 'PG', 'MA', 'AMZN'];
const STATUSES = ['NEW', 'FILLED', 'PARTIALLY_FILLED', 'CANCELLED', 'REJECTED'];
const VENUES = ['XNAS', 'XNYS', 'ARCX', 'BATS', 'IEXG'];

/** The same rows every run: a small linear congruential generator. */
function random(seed: number) {
  let s = seed;
  return () => (s = (s * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
}

function makeRows(count: number): Row[] {
  const r = random(7);
  const pick = <T>(list: T[]) => list[Math.floor(r() * list.length)]!;
  return Array.from({ length: count }, (_, i) => {
    const qty = (1 + Math.floor(r() * 99)) * 100;
    const price = Math.round((10 + r() * 890) * 100) / 100;
    const seconds = 30 * 60 + i * 7;
    return {
      order: `ORD-${String(i + 1).padStart(6, '0')}`,
      time: `14:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}.000`,
      symbol: pick(SYMBOLS),
      side: r() < 0.5 ? 'BUY' : 'SELL',
      qty,
      price,
      notional: Math.round(qty * price * 100) / 100,
      pnl: Math.round((r() - 0.5) * 120_000),
      status: pick(STATUSES),
      venue: pick(VENUES),
    };
  });
}

/** Every row in the grid: what the expressions in a proposal are graded against. */
export const rows = makeRows(400);

const COLUMNS: { id: string; name: string; type: 'number' | 'text' }[] = [
  { id: 'order', name: 'Order', type: 'text' },
  { id: 'time', name: 'Time', type: 'text' },
  { id: 'symbol', name: 'Symbol', type: 'text' },
  { id: 'side', name: 'Side', type: 'text' },
  { id: 'qty', name: 'Qty', type: 'number' },
  { id: 'price', name: 'Price', type: 'number' },
  { id: 'notional', name: 'Notional', type: 'number' },
  { id: 'pnl', name: 'P&L', type: 'number' },
  { id: 'status', name: 'Status', type: 'text' },
  { id: 'venue', name: 'Venue', type: 'text' },
];

function stats(id: string, numeric: boolean): AssistantColumn['stats'] {
  const values = rows.map((row) => row[id]!);
  if (numeric) {
    const nums = values as number[];
    return { min: Math.min(...nums), max: Math.max(...nums), mean: Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100 };
  }
  const counts = new Map<string, number>();
  for (const v of values) counts.set(String(v), (counts.get(String(v)) ?? 0) + 1);
  return { distinct: counts.size, top: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8) };
}

export const columns: AssistantColumn[] = COLUMNS.map((c) => ({ ...c, stats: stats(c.id, c.type === 'number') }));

export const layout: Layout = {
  schemaVersion: 1,
  columns: { price: { format: { decimals: 2 } } },
  rules: [{ id: 'rejected', name: 'Rejected orders', target: 'row', when: '[Status] = "REJECTED"', style: { color: '#f87171' } }],
  alerts: [{ id: 'big-fill', name: 'Big fill', scope: 'row', when: '[Notional] > 2000000', severity: 'warning', message: 'A fill over 2M' }],
  views: [{ id: 'open', name: 'Open orders', when: '[Status] = "NEW"' }],
};

export const context: AssistantContext = {
  gridId: 'orders',
  title: 'Orders',
  layoutName: 'Trader view',
  rowCount: rows.length,
  columns,
  layout,
  rows: rows.slice(0, 50),
  heldBack: ['Account'],
};
