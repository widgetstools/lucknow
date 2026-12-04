import type { ColDef } from 'ag-grid-community';

export interface Order {
  orderId: string;
  time: string;
  account: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  price: number;
  status: 'NEW' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELLED';
  venue: string;
}

export const SYMBOLS: Record<string, number> = {
  AAPL: 228.5, MSFT: 415.2, NVDA: 131.4, AMZN: 186.7, GOOGL: 167.3, META: 563.1, TSLA: 251.9, JPM: 211.4,
  V: 279.8, JNJ: 156.2, XOM: 118.6, WMT: 80.4, PG: 168.9, MA: 497.3, HD: 389.5, KO: 70.2,
};
const ACCOUNTS = ['ACC-ALPHA', 'ACC-BETA', 'ACC-GAMMA', 'BOT-MM'];
const VENUES = ['XNAS', 'XNYS', 'ARCX', 'BATS', 'IEXG'];
const STATUSES: Order['status'][] = ['NEW', 'PARTIALLY_FILLED', 'FILLED', 'FILLED', 'CANCELLED'];

export const symbols = Object.keys(SYMBOLS);

/** Seeded random numbers, so the demo shows the same orders on every load. */
function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const pick = <T,>(r: () => number, items: T[]) => items[Math.floor(r() * items.length)];

const orderId = (n: number) => `ORD-${String(n).padStart(6, '0')}`;
let nextId = 1;

export function makeOrders(count: number): Order[] {
  const r = random(42);
  const start = Date.UTC(2026, 11, 3, 14, 30);
  // Same ids on every call (React StrictMode calls state initializers twice).
  nextId = count + 1;
  return Array.from({ length: count }, (_, i) => {
    const symbol = pick(r, symbols);
    const ref = SYMBOLS[symbol];
    return {
      orderId: orderId(i + 1),
      time: new Date(start + i * 1700 + Math.floor(r() * 1000)).toISOString().slice(11, 23),
      account: pick(r, ACCOUNTS),
      symbol,
      side: r() < 0.5 ? 'BUY' : 'SELL',
      qty: (1 + Math.floor(r() * 50)) * 100,
      price: Math.round(ref * (0.98 + r() * 0.04) * 100) / 100,
      status: pick(r, STATUSES),
      venue: pick(r, VENUES),
    };
  });
}

export function newOrder(): Partial<Order> {
  return {
    orderId: orderId(nextId++),
    time: new Date().toISOString().slice(11, 23),
    account: ACCOUNTS[0],
    symbol: 'AAPL',
    side: 'BUY',
    qty: 100,
    price: SYMBOLS.AAPL,
    status: 'NEW',
    venue: VENUES[0],
  };
}

export const columnDefs: ColDef<Order>[] = [
  // wt-mono, wt-positive and wt-negative are cell classes from the design system's AG Grid theme.
  { field: 'orderId', headerName: 'Order', initialWidth: 120, editable: false, cellClass: 'wt-mono' },
  { field: 'time', initialWidth: 120, cellClass: 'wt-mono' },
  { field: 'account', initialWidth: 120 },
  { field: 'symbol', initialWidth: 95 },
  {
    field: 'side',
    initialWidth: 85,
    cellEditor: 'agSelectCellEditor',
    cellEditorParams: { values: ['BUY', 'SELL'] },
    cellClassRules: { 'wt-positive': (p) => p.value === 'BUY', 'wt-negative': (p) => p.value === 'SELL' },
  },
  { field: 'qty', headerName: 'Qty', initialWidth: 100, type: 'numericColumn', filter: 'agNumberColumnFilter' },
  { field: 'price', initialWidth: 105, type: 'numericColumn', filter: 'agNumberColumnFilter', enableCellChangeFlash: true },
  {
    colId: 'notional',
    headerName: 'Notional',
    initialWidth: 130,
    type: 'numericColumn',
    filter: 'agNumberColumnFilter',
    valueGetter: (p) => (p.data ? Math.round(p.data.qty * p.data.price * 100) / 100 : null),
    enableCellChangeFlash: true,
  },
  {
    field: 'status',
    initialWidth: 150,
    cellEditor: 'agSelectCellEditor',
    cellEditorParams: { values: ['NEW', 'PARTIALLY_FILLED', 'FILLED', 'CANCELLED'] },
  },
  { field: 'venue', initialWidth: 90 },
];

/** One execution of an order: filled and partly filled orders have one to four. */
export interface Fill {
  fillId: string;
  orderId: string;
  time: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  price: number;
  venue: string;
}

export function makeFills(orders: readonly Order[]): Fill[] {
  const r = random(7);
  const out: Fill[] = [];
  for (const o of orders) {
    if (o.status !== 'FILLED' && o.status !== 'PARTIALLY_FILLED') continue;
    const lots = o.qty / 100;
    const parts = Math.min(lots, 1 + Math.floor(r() * 4));
    // A partly filled order has filled about half its quantity.
    let left = o.status === 'FILLED' ? lots : Math.max(1, Math.floor(lots / 2));
    const [h, m, s] = o.time.split(':').map(Number);
    for (let i = 0; i < parts && left > 0; i++) {
      const take = i === parts - 1 ? left : Math.max(1, Math.floor(left / (parts - i)));
      left -= take;
      const at = (h! * 3600 + m! * 60 + s!) * 1000 + (i + 1) * Math.floor(200 + r() * 800);
      out.push({
        fillId: `${o.orderId.replace('ORD', 'FIL')}-${i + 1}`,
        orderId: o.orderId,
        time: new Date(at).toISOString().slice(11, 23),
        symbol: o.symbol,
        side: o.side,
        qty: take * 100,
        price: Math.round(o.price * (1 + (r() - 0.5) / 500) * 100) / 100,
        venue: pick(r, VENUES),
      });
    }
  }
  return out;
}

export const fillColumnDefs: ColDef<Fill>[] = [
  { field: 'fillId', headerName: 'Fill', initialWidth: 130, cellClass: 'wt-mono' },
  { field: 'orderId', headerName: 'Order', initialWidth: 120, cellClass: 'wt-mono' },
  { field: 'time', initialWidth: 120, cellClass: 'wt-mono' },
  { field: 'symbol', initialWidth: 95 },
  { field: 'side', initialWidth: 85, cellClassRules: { 'wt-positive': (p) => p.value === 'BUY', 'wt-negative': (p) => p.value === 'SELL' } },
  { field: 'qty', headerName: 'Qty', initialWidth: 100, type: 'numericColumn', filter: 'agNumberColumnFilter' },
  { field: 'price', initialWidth: 105, type: 'numericColumn', filter: 'agNumberColumnFilter' },
  { field: 'venue', initialWidth: 90 },
];
