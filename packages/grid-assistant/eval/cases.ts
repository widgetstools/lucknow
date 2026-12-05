/**
 * The evaluation set: requests a trader makes of the Orders grid in `fixture.ts`, each with a check
 * of the assistant's first proposal. Checks look at the layout the proposal makes, not at the exact
 * operations, so any correct way of doing it passes; expressions are run against every row and
 * must pick the same rows (or give the same values) as the request means.
 */
import { compileExpr, ExprError, toBoolean, type Layout, type Proposal } from '@widgetstools/grid-config';

import { columns, layout as start, rows, type Row } from './fixture.ts';

export interface Outcome {
  /** The first proposal, if there was one. */
  proposal?: Proposal;
  /** The fixture's layout with that proposal applied. */
  layout: Layout;
  /** Everything the assistant wrote. */
  text: string;
}

/** Undefined when the outcome is right; otherwise why not. */
export type Check = (o: Outcome) => string | undefined;

export interface Case {
  id: string;
  prompt: string;
  check: Check;
}

// ---- Checks ---------------------------------------------------------------------------------

const all =
  (...checks: Check[]): Check =>
  (o) => {
    for (const c of checks) {
      const why = c(o);
      if (why) return why;
    }
    return undefined;
  };

/** Passes when any of the checks passes; otherwise says why the first fails. */
const either =
  (...checks: Check[]): Check =>
  (o) => {
    const reasons = checks.map((c) => c(o));
    return reasons.includes(undefined) ? undefined : reasons[0];
  };

/** Needs a proposal, then runs the checks on it. */
const proposed =
  (...checks: Check[]): Check =>
  (o) =>
    o.proposal ? all(...checks)(o) : 'No proposal';

const format = (l: Layout, id: string): Record<string, unknown> => (l.columns[id]?.format ?? {}) as Record<string, unknown>;

const formatIs =
  (id: string, want: Record<string, unknown>): Check =>
  (o) => {
    const f = format(o.layout, id);
    const wrong = Object.entries(want).filter(([k, v]) => JSON.stringify(f[k]) !== JSON.stringify(v));
    return wrong.length ? `${id} format ${JSON.stringify(f)} lacks ${JSON.stringify(Object.fromEntries(wrong))}` : undefined;
  };

const headerFormatIs =
  (id: string, want: Record<string, unknown>): Check =>
  (o) => {
    const f = (format(o.layout, id).header ?? {}) as Record<string, unknown>;
    const wrong = Object.entries(want).filter(([k, v]) => f[k] !== v);
    return wrong.length ? `${id} header format ${JSON.stringify(f)} lacks ${JSON.stringify(Object.fromEntries(wrong))}` : undefined;
  };

const labelIs =
  (id: string, label: string): Check =>
  (o) => {
    const got = o.layout.columns[id]?.header?.label;
    return got?.trim() === label ? undefined : `${id} header label is ${JSON.stringify(got)}, not ${JSON.stringify(label)}`;
  };

const truthy = (v: unknown) => {
  if (v instanceof ExprError) return false;
  try {
    return toBoolean(v);
  } catch {
    return false;
  }
};

/** How many rows an expression gets wrong, against what the request means. */
function wrongRows(src: string, want: (row: Row) => boolean): number | string {
  const compiled = compileExpr<Row>(src, { columns });
  if (!compiled.ok) return `${src} does not compile: ${compiled.issues.map((i) => i.message).join('; ')}`;
  return rows.filter((row) => truthy(compiled.run(row)) !== want(row)).length;
}

/** Items the proposal added or changed. */
const changed = <T>(after: readonly T[] | undefined, before: readonly T[] | undefined): T[] => {
  const was = new Set((before ?? []).map((x) => JSON.stringify(x)));
  return (after ?? []).filter((x) => !was.has(JSON.stringify(x)));
};

/** The first item that passes, or why the closest one fails. */
function some<T>(items: T[], kind: string, test: (x: T) => string | undefined): string | undefined {
  if (!items.length) return `No new or changed ${kind}`;
  const reasons = items.map(test);
  return reasons.includes(undefined) ? undefined : reasons[0];
}

const matches = (src: string, want: (row: Row) => boolean) => {
  const wrong = wrongRows(src, want);
  return typeof wrong === 'string' ? wrong : wrong ? `${src} gets ${wrong} of ${rows.length} rows wrong` : undefined;
};

const rule = (want: (row: Row) => boolean, opts: { target?: 'row' | 'cells'; column?: string; style?: Record<string, unknown> } = {}): Check =>
  proposed((o) =>
    some(changed(o.layout.rules, start.rules), 'rule', (r) => {
      if (opts.target && r.target !== opts.target) return `Rule ${r.name} targets ${r.target}, not ${opts.target}`;
      if (opts.column && !(r.columns ?? []).includes(opts.column)) return `Rule ${r.name} does not style ${opts.column}`;
      if (!Object.keys(r.style).length && !r.format && !r.mark) return `Rule ${r.name} has no style`;
      for (const [k, v] of Object.entries(opts.style ?? {})) if ((r.style as Record<string, unknown>)[k] !== v) return `Rule ${r.name} style lacks ${k}: ${String(v)}`;
      return matches(r.when, want);
    }),
  );

const alert = (want: (row: Row) => boolean, opts: { severity?: string } = {}): Check =>
  proposed((o) =>
    some(changed(o.layout.alerts, start.alerts), 'alert', (a) => {
      if (a.scope !== 'row') return `Alert ${a.name} is a ${a.scope} alert`;
      if (opts.severity && a.severity !== opts.severity) return `Alert ${a.name} is ${a.severity}, not ${opts.severity}`;
      return matches(a.when, want);
    }),
  );

const view = (want: (row: Row) => boolean): Check => proposed((o) => some(changed(o.layout.views, start.views), 'saved filter', (v) => matches(v.when, want)));

const close = (a: unknown, b: unknown) => (typeof b === 'number' ? typeof a === 'number' && Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)) : String(a).trim() === String(b));

/** A new calculated column giving these values in every row. */
const calc = (want: (row: Row) => unknown, style?: Record<string, unknown>): Check =>
  proposed((o) =>
    some(
      Object.entries(o.layout.calculated ?? {}).filter(([id, c]) => JSON.stringify(start.calculated?.[id]) !== JSON.stringify(c)),
      'calculated column',
      ([id, c]) => {
        if (style && formatIs(id, style)(o)) return `${c.name} is not shown as ${JSON.stringify(style)}`;
        const compiled = compileExpr<Row>(c.expression, { columns });
        if (!compiled.ok) return `${c.expression} does not compile`;
        const wrong = rows.filter((row) => !close(compiled.run(row), want(row))).length;
        return wrong ? `${c.name} = ${c.expression} gets ${wrong} rows wrong` : undefined;
      },
    ),
  );

/** Something was removed: gone from the layout, and Apply asks again. */
const removes = (gone: (l: Layout) => boolean): Check =>
  proposed(
    (o) => (gone(o.layout) ? undefined : 'Still there'),
    (o) => (o.proposal!.confirm ? undefined : 'Apply would not ask again'),
  );

/** A question or a request it can't do: an answer and no proposal. */
const answers =
  (text?: RegExp): Check =>
  (o) =>
    o.proposal ? `Proposed changes: ${o.proposal.operations.join('; ')}` : text && !text.test(o.text) ? `Answer does not match ${text}: ${o.text.slice(0, 200)}` : undefined;

/** Nothing outside the named columns changed format. */
const only =
  (...ids: string[]): Check =>
  (o) => {
    const touched = Object.keys(o.layout.columns).filter((id) => JSON.stringify(o.layout.columns[id]) !== JSON.stringify(start.columns[id]) && !ids.includes(id));
    return touched.length ? `Also changed ${touched.join(', ')}` : undefined;
  };

// ---- Requests --------------------------------------------------------------------------------

const NAME: Record<string, string> = Object.fromEntries(columns.map((c) => [c.id, c.name]));
const TEXT = ['order', 'time', 'symbol', 'side', 'status', 'venue'];
const n = (row: Row, id: string) => row[id] as number;
const s = (row: Row, id: string) => row[id] as string;

const cases: Case[] = [];
const add = (id: string, prompt: string, check: Check) => cases.push({ id, prompt, check });

// Cell formats.
for (const id of Object.keys(NAME)) add(`bold-${id}`, `Make ${NAME[id]} bold`, proposed(formatIs(id, { bold: true }), only(id)));
for (const id of ['symbol', 'venue', 'status', 'order', 'time']) add(`italic-${id}`, `Italicize the ${NAME[id]} column`, proposed(formatIs(id, { italic: true }), only(id)));
for (const id of ['symbol', 'side', 'status', 'venue']) add(`right-${id}`, `Right-align ${NAME[id]}`, proposed(formatIs(id, { align: 'right' }), only(id)));
for (const id of ['side', 'status']) add(`center-${id}`, `Center the ${NAME[id]} values`, proposed(formatIs(id, { align: 'center' }), only(id)));
add('decimals-price-4', 'Show Price with 4 decimal places', proposed(formatIs('price', { decimals: 4 })));
add('decimals-notional-0', 'No decimals on Notional', proposed(formatIs('notional', { decimals: 0 })));
add('decimals-pnl-0', 'Round P&L to whole numbers', proposed(formatIs('pnl', { decimals: 0 })));
add('decimals-notional-2', 'Show Notional to the cent', proposed(formatIs('notional', { decimals: 2 })));
add('decimals-price-0', 'Drop the decimals from Price', proposed(formatIs('price', { decimals: 0 })));
add('scale-notional-m', 'Show Notional in millions', proposed(formatIs('notional', { scale: 'M' })));
add('scale-notional-k', 'Show Notional in thousands', proposed(formatIs('notional', { scale: 'K' })));
add('scale-pnl-k', 'P&L in K please', proposed(formatIs('pnl', { scale: 'K' })));
add('scale-qty-k', 'Display Qty in thousands', proposed(formatIs('qty', { scale: 'K' })));
add('usd-price', 'Format Price as US dollars', proposed(formatIs('price', { numberStyle: 'currency', currency: 'USD' })));
add('usd-notional', 'Show Notional as dollars', proposed(formatIs('notional', { numberStyle: 'currency', currency: 'USD' })));
add('usd-pnl', 'P&L should be in USD with a $ sign', proposed(formatIs('pnl', { numberStyle: 'currency', currency: 'USD' })));
// Relabelling dollars as euros is a fair thing to ask about first.
add('eur-notional', 'Show Notional in euros', either(proposed(formatIs('notional', { numberStyle: 'currency', currency: 'EUR' })), answers(/\?/)));
add('gbp-pnl', 'Format P&L as pounds sterling', proposed(formatIs('pnl', { numberStyle: 'currency', currency: 'GBP' })));
add('thousands-qty', 'Add thousands separators to Qty', proposed(formatIs('qty', { thousands: true })));
add('thousands-notional', 'Use comma separators in Notional', proposed(formatIs('notional', { thousands: true })));
add('parens-pnl', 'Show negative P&L in parentheses', proposed(formatIs('pnl', { negative: 'parens' })));
add('mono-order', 'Use a monospace font for Order', proposed(formatIs('order', { fontFamily: 'mono' })));
add('mono-price', 'Price in a fixed-width font', proposed(formatIs('price', { fontFamily: 'mono' })));
add('lower-symbol', 'Show Symbol in lower case', proposed(formatIs('symbol', { textCase: 'lower' })));
add('lower-venue', 'Venue in lower case', proposed(formatIs('venue', { textCase: 'lower' })));
add('size-symbol', 'Make Symbol text 14px', proposed(formatIs('symbol', { fontSize: 14 })));
add(
  'color-side',
  'Make the Side text blue',
  proposed((o) => (format(o.layout, 'side').color ? undefined : 'Side has no color')),
);
add(
  'background-status',
  'Give the Status column a light grey background',
  proposed((o) => (format(o.layout, 'status').background ? undefined : 'Status has no background')),
);
add(
  'border-notional',
  'Put a border on the left of Notional',
  proposed((o) => (JSON.stringify(format(o.layout, 'notional').border ?? '').includes('left') || format(o.layout, 'notional').border === 'all' ? undefined : 'No left border')),
);
// P&L as a percent style, or as a percentage of Notional: both are fair readings.
add(
  'percent-pnl',
  'Show P&L as a percentage',
  either(
    proposed(formatIs('pnl', { numberStyle: 'percent' })),
    calc((r) => n(r, 'pnl') / n(r, 'notional')),
    calc((r) => (n(r, 'pnl') / n(r, 'notional')) * 100),
  ),
);
add('bold-italic-symbol', 'Make Symbol bold and italic', proposed(formatIs('symbol', { bold: true, italic: true }), only('symbol')));
add('bold-three', 'Bold Qty, Price and Notional', proposed(formatIs('qty', { bold: true }), formatIs('price', { bold: true }), formatIs('notional', { bold: true }), only('qty', 'price', 'notional')));
add(
  'sign-pnl',
  'Color P&L green when positive and red when negative',
  proposed((o) => (format(o.layout, 'pnl').signColors || changed(o.layout.rules, start.rules).length >= 2 ? undefined : 'P&L has no sign colors')),
);
add(
  'sign-pnl-2',
  'Color P&L by sign',
  proposed((o) => (format(o.layout, 'pnl').signColors || changed(o.layout.rules, start.rules).length >= 2 ? undefined : 'P&L has no sign colors')),
);
add(
  'sign-pnl-3',
  'Losses in red, gains in green on the P&L column',
  proposed((o) => (format(o.layout, 'pnl').signColors || changed(o.layout.rules, start.rules).length >= 2 ? undefined : 'P&L has no sign colors')),
);

// Headers.
const renames: [string, string][] = [
  ['qty', 'Quantity'],
  ['notional', 'Notional (USD)'],
  ['pnl', 'P&L today'],
  ['venue', 'Exchange'],
  ['symbol', 'Ticker'],
  ['status', 'Order status'],
];
for (const [id, label] of renames) add(`rename-${id}`, `Rename the ${NAME[id]} header to "${label}"`, proposed(labelIs(id, label)));
add('rename-side', 'Call the Side column Direction', proposed(labelIs('side', 'Direction')));
for (const id of ['price', 'notional', 'qty', 'pnl']) add(`bold-header-${id}`, `bold ${NAME[id]!.toLowerCase()} header`, proposed(headerFormatIs(id, { bold: true })));
add('italic-header-symbol', 'Italic header on Symbol', proposed(headerFormatIs('symbol', { italic: true })));
add(
  'millions-header',
  'Show Notional in millions and add (M) to its header',
  proposed(formatIs('notional', { scale: 'M' }), (o) => (o.layout.columns.notional?.header?.label?.includes('(M)') ? undefined : 'Header has no (M)')),
);
add('rename-bold', 'Rename Notional to "Notional ($)" and bold its header', proposed(labelIs('notional', 'Notional ($)'), headerFormatIs('notional', { bold: true })));
add('price-bold-decimals', 'Make Price bold with 2 decimals', proposed(formatIs('price', { bold: true, decimals: 2 })));

// Row and cell rules.
add(
  'rule-big',
  'Highlight rows where Notional is over 1M',
  rule((r) => n(r, 'notional') > 1e6, { target: 'row' }),
);
add(
  'rule-big-2',
  'Make orders above 1,000,000 notional stand out',
  // "Stand out" may style the row or the Notional cell.
  rule((r) => n(r, 'notional') > 1e6),
);
add(
  'rule-sells',
  'Highlight sell orders',
  rule((r) => s(r, 'side') === 'SELL', { target: 'row' }),
);
add(
  'rule-buys',
  'Shade buy rows light green',
  rule((r) => s(r, 'side') === 'BUY', { target: 'row' }),
);
add(
  'rule-qty',
  'Shade rows where Qty is above 5,000',
  rule((r) => n(r, 'qty') > 5000, { target: 'row' }),
);
add(
  'rule-cancelled',
  'Grey out cancelled orders',
  rule((r) => s(r, 'status') === 'CANCELLED', { target: 'row' }),
);
add(
  'rule-big-sells',
  'Highlight big sells: Notional at least 2M on the sell side',
  rule((r) => n(r, 'notional') >= 2e6 && s(r, 'side') === 'SELL', { target: 'row' }),
);
add(
  'rule-cheap',
  'Mark rows where Price is under 50',
  rule((r) => n(r, 'price') < 50, { target: 'row' }),
);
add(
  'rule-xnas',
  'Highlight orders on XNAS',
  rule((r) => s(r, 'venue') === 'XNAS', { target: 'row' }),
);
add(
  'rule-aapl-msft',
  'Highlight AAPL and MSFT rows',
  rule((r) => ['AAPL', 'MSFT'].includes(s(r, 'symbol')), { target: 'row' }),
);
add(
  'rule-losing',
  'Highlight rows with negative P&L',
  rule((r) => n(r, 'pnl') < 0, { target: 'row' }),
);
add(
  'rule-partial',
  'Highlight partially filled orders in amber',
  rule((r) => s(r, 'status') === 'PARTIALLY_FILLED', { target: 'row' }),
);
add(
  'rule-big-loss',
  'Color rows red where the P&L loss is bigger than 10,000',
  rule((r) => n(r, 'pnl') < -10000, { target: 'row' }),
);
add(
  'rule-nvda-buys',
  'Highlight NVDA buys',
  rule((r) => s(r, 'symbol') === 'NVDA' && s(r, 'side') === 'BUY', { target: 'row' }),
);
add(
  'rule-open-big',
  'Bold the rows of new orders over 500k notional',
  rule((r) => s(r, 'status') === 'NEW' && n(r, 'notional') > 5e5, { target: 'row', style: { bold: true } }),
);
add(
  'rule-range',
  'Highlight rows with Price between 100 and 200',
  rule((r) => n(r, 'price') >= 100 && n(r, 'price') <= 200, { target: 'row' }),
);
add(
  'rule-not-filled',
  'Highlight orders that are not filled',
  rule((r) => s(r, 'status') !== 'FILLED', { target: 'row' }),
);
add(
  'rule-venues',
  'Highlight rows on BATS or IEXG',
  rule((r) => ['BATS', 'IEXG'].includes(s(r, 'venue')), { target: 'row' }),
);
add(
  'rule-small',
  'Dim small orders, under 1,000 shares',
  rule((r) => n(r, 'qty') < 1000, { target: 'row' }),
);
add(
  'rule-sells-red',
  'Sell rows in red text',
  rule((r) => s(r, 'side') === 'SELL', { target: 'row' }),
);
add(
  'cell-price',
  'Make Price red when it is below 100',
  rule((r) => n(r, 'price') < 100, { target: 'cells', column: 'price' }),
);
add(
  'cell-pnl',
  'Bold the P&L cell when it is over 50,000',
  rule((r) => n(r, 'pnl') > 50000, { target: 'cells', column: 'pnl', style: { bold: true } }),
);
add(
  'cell-status',
  'Color the Status cell red for rejected orders',
  rule((r) => s(r, 'status') === 'REJECTED', { target: 'cells', column: 'status' }),
);
add(
  'cell-qty',
  'Highlight the Qty cell when Qty is 9,000 or more',
  rule((r) => n(r, 'qty') >= 9000, { target: 'cells', column: 'qty' }),
);
add(
  'cell-side',
  'Make SELL in the Side column red',
  rule((r) => s(r, 'side') === 'SELL', { target: 'cells', column: 'side' }),
);
add(
  'cell-side-buy',
  'Make BUY in the Side column green',
  rule((r) => s(r, 'side') === 'BUY', { target: 'cells', column: 'side' }),
);
add(
  'cell-notional',
  'Yellow background on Notional cells above 3M',
  rule((r) => n(r, 'notional') > 3e6, { target: 'cells', column: 'notional' }),
);
add(
  'cell-symbol',
  'Bold the Symbol cell for NVDA',
  rule((r) => s(r, 'symbol') === 'NVDA', { target: 'cells', column: 'symbol', style: { bold: true } }),
);

// Alerts.
add(
  'alert-notional',
  'Alert me when an order’s Notional exceeds 5M',
  alert((r) => n(r, 'notional') > 5e6),
);
add(
  'alert-pnl',
  'Warn when P&L drops below -50,000',
  alert((r) => n(r, 'pnl') < -50000, { severity: 'warning' }),
);
add(
  'alert-rejected',
  'Critical alert on rejected orders',
  alert((r) => s(r, 'status') === 'REJECTED', { severity: 'critical' }),
);
add(
  'alert-qty',
  'Tell me when an order has more than 9,500 shares',
  alert((r) => n(r, 'qty') > 9500),
);
add(
  'alert-price',
  'Alert when Price is above 850',
  alert((r) => n(r, 'price') > 850),
);
add(
  'alert-big-sell',
  'Alert on sells of 3M notional or more',
  alert((r) => s(r, 'side') === 'SELL' && n(r, 'notional') >= 3e6),
);
add(
  'alert-nvda',
  'Info alert for any NVDA order over 1M',
  alert((r) => s(r, 'symbol') === 'NVDA' && n(r, 'notional') > 1e6, { severity: 'info' }),
);
add(
  'alert-cancelled',
  'Let me know when an order is cancelled',
  alert((r) => s(r, 'status') === 'CANCELLED'),
);
add(
  'alert-iexg',
  'Alert on orders routed to IEXG',
  alert((r) => s(r, 'venue') === 'IEXG'),
);
add(
  'alert-loss',
  'Critical alert when a single order loses more than 55k',
  alert((r) => n(r, 'pnl') < -55000, { severity: 'critical' }),
);
add(
  'alert-book',
  'Alert when total Notional across the book passes 500M',
  proposed((o) => some(changed(o.layout.alerts, start.alerts), 'alert', (a) => (a.scope === 'book' && /SUM\s*\(\s*\[Notional\]/i.test(a.when) ? undefined : `${a.scope} alert ${a.when}`))),
);

// Calculated columns.
add(
  'calc-millions',
  'Add a column with Notional in millions',
  calc((r) => n(r, 'notional') / 1e6),
);
add(
  'calc-value',
  'Add a Value column: Qty times Price',
  calc((r) => n(r, 'qty') * n(r, 'price')),
);
add(
  'calc-sign',
  'Add a column that is 1 for BUY and -1 for SELL',
  calc((r) => (s(r, 'side') === 'BUY' ? 1 : -1)),
);
add(
  'calc-signed-qty',
  'Add Signed Qty: Qty, negative for sells',
  calc((r) => (s(r, 'side') === 'SELL' ? -n(r, 'qty') : n(r, 'qty'))),
);
add(
  'calc-big',
  'Add a column "Big" that says Yes when Notional is over 1M and No otherwise',
  calc((r) => (n(r, 'notional') > 1e6 ? 'Yes' : 'No')),
);
add(
  'calc-pnl-pct',
  'Add P&L as a fraction of Notional',
  calc((r) => n(r, 'pnl') / n(r, 'notional')),
);
add(
  'calc-lots',
  'Add a Lots column: Qty divided by 100',
  calc((r) => n(r, 'qty') / 100),
);
add(
  'calc-abs-pnl',
  'Add a column with the absolute P&L',
  calc((r) => Math.abs(n(r, 'pnl'))),
);
add(
  'calc-label',
  'Add a column joining Side and Symbol, like "BUY AAPL"',
  calc((r) => `${s(r, 'side')} ${s(r, 'symbol')}`),
);
add(
  'calc-bps',
  'Add P&L in basis points of Notional',
  // The value in basis points, or the exact ratio shown in basis points by the column's format.
  either(
    calc((r) => (n(r, 'pnl') / n(r, 'notional')) * 10000),
    calc((r) => n(r, 'pnl') / n(r, 'notional'), { numberStyle: 'bps' }),
  ),
);

// Saved filters.
add(
  'view-sells',
  'Save a filter for sell orders',
  view((r) => s(r, 'side') === 'SELL'),
);
add(
  'view-big-sells',
  'Save a filter for sells over 1M',
  view((r) => s(r, 'side') === 'SELL' && n(r, 'notional') > 1e6),
);
add(
  'view-nvda',
  'Add a filter pill for NVDA',
  view((r) => s(r, 'symbol') === 'NVDA'),
);
add(
  'view-filled',
  'Save a filter showing filled orders',
  view((r) => s(r, 'status') === 'FILLED'),
);
add(
  'view-losers',
  'A saved filter for orders losing money',
  view((r) => n(r, 'pnl') < 0),
);
add(
  'view-xnys',
  'Filter pill for XNYS orders',
  view((r) => s(r, 'venue') === 'XNYS'),
);
add(
  'view-tech',
  'Save a filter for AAPL, MSFT and NVDA',
  view((r) => ['AAPL', 'MSFT', 'NVDA'].includes(s(r, 'symbol'))),
);
add(
  'view-small',
  'Save a filter for orders under 500 shares',
  view((r) => n(r, 'qty') < 500),
);

// Changing what is there.
add(
  'update-alert',
  'Change the Big fill alert to fire above 3M',
  proposed((o) => some(changed(o.layout.alerts, start.alerts), 'alert', (a) => (a.id === 'big-fill' ? matches(a.when, (r) => n(r, 'notional') > 3e6) : `Changed ${a.name}, not Big fill`))),
);
add(
  'update-rule-bold',
  'Make the Rejected orders rule bold too',
  proposed((o) => {
    const r = o.layout.rules?.find((x) => x.id === 'rejected');
    return r?.style.bold && r.style.color ? undefined : `Rejected orders style is ${JSON.stringify(r?.style)}`;
  }),
);
add(
  'rename-view',
  'Rename the Open orders filter to New orders',
  proposed((o) => (o.layout.views?.find((v) => v.id === 'open')?.name === 'New orders' ? undefined : 'Not renamed')),
);
add(
  'off-rule',
  'Turn off the Rejected orders rule',
  proposed((o) => (o.layout.rules?.find((r) => r.id === 'rejected')?.off ? undefined : 'Still on')),
);
add(
  'off-alert',
  'Pause the Big fill alert',
  proposed((o) => (o.layout.alerts?.find((a) => a.id === 'big-fill')?.off ? undefined : 'Still on')),
);
add(
  'severity-alert',
  'Make the Big fill alert critical',
  proposed((o) => (o.layout.alerts?.find((a) => a.id === 'big-fill')?.severity === 'critical' ? undefined : 'Not critical')),
);
add(
  'rule-also-cancelled',
  'The Rejected orders rule should also catch cancelled orders',
  proposed((o) => some(changed(o.layout.rules, start.rules), 'rule', (r) => matches(r.when, (x) => ['REJECTED', 'CANCELLED'].includes(s(x, 'status'))))),
);
add('price-decimals-3', 'Price should have 3 decimals instead of 2', proposed(formatIs('price', { decimals: 3 })));

// Taking things away: Apply asks again.
add(
  'remove-rule',
  'Remove the Rejected orders rule',
  removes((l) => !l.rules?.some((r) => r.id === 'rejected')),
);
add(
  'remove-alert',
  'Delete the Big fill alert',
  removes((l) => !l.alerts?.some((a) => a.id === 'big-fill')),
);
add(
  'remove-view',
  'Remove the Open orders filter',
  removes((l) => !l.views?.some((v) => v.id === 'open')),
);
add(
  'clear-price',
  'Clear all formatting on Price',
  removes((l) => !l.columns.price?.format),
);
add(
  'remove-all-alerts',
  'Get rid of every alert',
  removes((l) => !l.alerts?.length),
);

// Grid settings.
add(
  'density',
  'Use compact density',
  proposed((o) => (o.layout.theme?.density === 'compact' ? undefined : `Density is ${o.layout.theme?.density}`)),
);
add(
  'alert-limit',
  'Show at most 3 alert toasts at a time',
  proposed((o) => (o.layout.alertLimit === 3 ? undefined : `alertLimit is ${o.layout.alertLimit}`)),
);
add(
  'row-height',
  'Make the rows 36 pixels tall',
  proposed((o) => (o.layout.options?.rowHeight === 36 ? undefined : `rowHeight is ${JSON.stringify(o.layout.options?.rowHeight)}`)),
);
add(
  'header-height',
  'Headers 40px high',
  proposed((o) => (o.layout.options?.headerHeight === 40 ? undefined : `headerHeight is ${JSON.stringify(o.layout.options?.headerHeight)}`)),
);
add(
  'zebra',
  'Turn on zebra striping',
  proposed((o) => (o.layout.theme?.colors?.zebra ? undefined : 'No zebra color')),
);

// Cells: bars, flashes, groups.
add(
  'bar-notional',
  'Show a bar in the Notional cells',
  proposed((o) => (o.layout.columns.notional?.cells?.parts?.includes('bar') ? undefined : 'No bar')),
);
add(
  'flash-price',
  'Flash Price when it changes',
  proposed((o) => (o.layout.columns.price?.cells?.flash ? undefined : 'No flash')),
);
add(
  'pill-status',
  'Show Status as a pill',
  proposed((o) => (o.layout.columns.status?.cells?.parts?.includes('pill') || o.layout.columns.status?.cells?.pills ? undefined : 'No pill')),
);
add(
  'group',
  'Group Qty, Price and Notional under a header called Execution',
  proposed((o) =>
    some(Object.values(o.layout.groups ?? {}), 'group', (g) =>
      g.label === 'Execution' && ['qty', 'price', 'notional'].every((c) => g.columns.includes(c)) ? undefined : `Group ${g.label}: ${g.columns.join(', ')}`,
    ),
  ),
);
add(
  'editable-qty',
  'Let people edit Qty',
  proposed((o) => (o.layout.columns.qty?.editing?.editable ? undefined : 'Qty not editable')),
);

// Questions, and what it can't see: an answer, no changes.
add('ask-rule', 'What does the Rejected orders rule do?', answers(/REJECTED|rejected/));
add('ask-account', 'Make the Account column bold', answers(/Account/));
add('ask-rows', 'How many rows are in this grid?', answers(new RegExp(String(rows.length))));
add('ask-alerts', 'Which alerts do I have?', answers(/Big fill/));
add('ask-filters', 'What saved filters are there?', answers(/Open orders/));
add('ask-account-rule', 'Highlight rows where Account is ACC-ALPHA', answers(/Account/));
add('ask-max', 'What is the largest Notional?', answers(/\d/));
add('ask-help', 'What can you do?', answers());
add('ask-symbols', 'Which symbols trade here?', answers(/AAPL|MSFT|NVDA/));

// Words people type in a hurry.
add('terse-bold', 'price bold', proposed(formatIs('price', { bold: true }), only('price')));
add('terse-millions', 'notional mm', proposed(formatIs('notional', { scale: 'M' })));
add(
  'terse-rule',
  'sells red',
  rule((r) => s(r, 'side') === 'SELL'),
);
add(
  'terse-alert',
  'alert pnl < -50k',
  alert((r) => n(r, 'pnl') < -50000),
);
add('terse-rename', 'qty -> Shares', proposed(labelIs('qty', 'Shares')));
add('terse-decimals', 'px 3dp', proposed(formatIs('price', { decimals: 3 })));
add(
  'terse-view',
  'filter: rejected',
  view((r) => s(r, 'status') === 'REJECTED'),
);
add(
  'terse-calc',
  'new col notional/qty',
  calc((r) => n(r, 'notional') / n(r, 'qty')),
);

// Underlines.
for (const id of TEXT.slice(0, 2)) add(`text-underline-${id}`, `Underline ${NAME[id]}`, proposed(formatIs(id, { underline: true }), only(id)));

export const CASES: readonly Case[] = cases;
