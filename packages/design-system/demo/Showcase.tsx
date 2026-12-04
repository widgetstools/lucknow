import { DataGrid } from '@widgetstools/datagrid';
import { colors, palette, type SemanticColors } from '@widgetstools/design-system';
import { agGridCssVarTheme, agGridTheme } from '@widgetstools/design-system/ag-grid';
import type { GridOptions } from 'ag-grid-community';
import type { ColorSchemePreference } from '@widgetstools/design-system';
import { ArrowDownRight, ArrowUpRight, Bell, Download, Monitor, Moon, Plus, Search, Sun } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';

import { columnDefs as orderColumns, makeOrders, newOrder, type Order } from '../../datagrid/demo/data';
import { Avatar, AvatarFallback } from './components/ui/avatar';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './components/ui/card';
import { Input } from './components/ui/input';
import { Switch } from './components/ui/switch';
import { cn } from './lib-utils';

type Token = keyof SemanticColors;

const COLOR_GROUPS: { title: string; note: string; tokens: Token[] }[] = [
  { title: 'Surfaces', note: 'Page, cards, menus, the chrome around data, and grids', tokens: ['background', 'card', 'popover', 'chrome', 'grid', 'grid-chrome', 'muted', 'accent'] },
  { title: 'Text', note: 'Body text, secondary text, headers', tokens: ['foreground', 'muted-foreground', 'chrome-foreground', 'accent-foreground'] },
  { title: 'Actions & states', note: 'Apricot leads; status colors stay quiet until needed', tokens: ['primary', 'primary-text', 'secondary', 'destructive', 'success', 'warning', 'info'] },
  { title: 'Trading', note: 'Up/down, buy/sell, P&L, flashes', tokens: ['positive', 'negative', 'positive-muted', 'negative-muted'] },
  { title: 'Charts', note: 'Distinct hues of similar weight', tokens: ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5'] },
  { title: 'Lines & focus', note: 'Borders, inputs and focus rings', tokens: ['border', 'input', 'ring'] },
];

const RAMPS = ['neutral', 'apricot', 'green', 'red', 'yellow', 'azure'] as const;

const TYPE_SCALE = [
  { cls: 'text-4xl font-semibold tracking-tight', label: 'Display · 36', sample: 'Markets, in focus' },
  { cls: 'text-2xl font-semibold tracking-tight', label: 'Heading · 24', sample: 'Order blotter' },
  { cls: 'text-lg font-medium', label: 'Title · 18', sample: 'Positions by account' },
  { cls: 'text-sm', label: 'Body · 14', sample: 'Orders are checked for risk before they reach the exchange.' },
  { cls: 'text-xs text-muted-foreground', label: 'Caption · 12', sample: 'Updated 14:32:05 · Delayed 15 min' },
  { cls: 'font-mono text-sm tabular-nums', label: 'Mono · 14', sample: 'AAPL  228.50  +1.24%  1,250,000' },
];

function Section({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="border-t py-14">
      <div className="mb-8">
        <div className="text-primary-text font-mono text-xs tracking-widest uppercase">{eyebrow}</div>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function Sparkline({ points, up }: { points: number[]; up: boolean }) {
  const max = Math.max(...points);
  const min = Math.min(...points);
  const d = points.map((p, i) => `${(i / (points.length - 1)) * 100},${28 - ((p - min) / (max - min || 1)) * 26}`).join(' ');
  return (
    <svg viewBox="0 0 100 30" className="h-8 w-full" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={d} fill="none" stroke={up ? 'var(--positive)' : 'var(--negative)'} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Ticker({ symbol, name, price, change, points }: { symbol: string; name: string; price: number; change: number; points: number[] }) {
  const up = change >= 0;
  return (
    <div className="bg-card rounded-md border p-3 shadow-sm">
      <div className="flex items-start justify-between">
        <div>
          <div className="font-mono text-sm font-semibold">{symbol}</div>
          <div className="text-muted-foreground text-xs">{name}</div>
        </div>
        <Badge variant={up ? 'positive' : 'negative'}>
          {up ? <ArrowUpRight /> : <ArrowDownRight />}
          {up ? '+' : ''}
          {change.toFixed(2)}%
        </Badge>
      </div>
      <div className="mt-2 font-mono text-xl font-medium tabular-nums">{price.toFixed(2)}</div>
      <Sparkline points={points} up={up} />
    </div>
  );
}

const TICKERS = [
  { symbol: 'NVDA', name: 'NVIDIA', price: 131.42, change: 2.31, points: [10, 12, 11, 14, 13, 16, 15, 18, 17, 21] },
  { symbol: 'TSLA', name: 'Tesla', price: 251.88, change: -1.42, points: [20, 19, 21, 18, 17, 18, 15, 16, 13, 12] },
];

function SchemeSwitcher({ scheme, onChange }: { scheme: ColorSchemePreference; onChange: (s: ColorSchemePreference) => void }) {
  const options: { value: ColorSchemePreference; label: string; icon: ReactNode }[] = [
    { value: 'light', label: 'Light', icon: <Sun /> },
    { value: 'dark', label: 'Dark', icon: <Moon /> },
    { value: 'system', label: 'System', icon: <Monitor /> },
  ];
  return (
    <div role="radiogroup" aria-label="Color scheme" className="bg-muted flex rounded-md p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={scheme === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'text-muted-foreground flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors [&_svg]:size-3.5',
            'focus-visible:ring-ring/50 outline-none focus-visible:ring-[3px]',
            scheme === o.value && 'bg-background text-foreground shadow-sm',
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Swatch({ token, value }: { token: Token; value: string }) {
  return (
    <div className="min-w-0">
      <div className="h-14 rounded-md border" style={{ background: `var(--${token})` }} />
      <div className="mt-2 truncate font-mono text-xs font-medium">--{token}</div>
      <div className="text-muted-foreground truncate font-mono text-[11px]" title={value}>
        {value}
      </div>
    </div>
  );
}

function OrdersGrid({ themeKind }: { themeKind: 'params' | 'cssVars' }) {
  // Read once when the grid is created; switching theme kind re-creates the grid (key).
  const gridOptions = useMemo<GridOptions<Order>>(
    () => ({
      rowData: makeOrders(500),
      columnDefs: orderColumns,
      theme: themeKind === 'params' ? agGridTheme : agGridCssVarTheme,
      getRowId: (p) => p.data.orderId,
    }),
    [themeKind],
  );
  return (
    <DataGrid<Order>
      key={themeKind}
      title="Orders"
      gridOptions={gridOptions}
      newRow={newOrder}
      licenseKey={import.meta.env.VITE_AG_GRID_LICENSE_KEY}
    />
  );
}

export function Showcase({
  scheme,
  resolved,
  setScheme,
}: {
  scheme: ColorSchemePreference;
  resolved: 'light' | 'dark';
  setScheme: (s: ColorSchemePreference) => void;
}) {
  const [notify, setNotify] = useState(true);
  const [compact, setCompact] = useState(false);
  const [themeKind, setThemeKind] = useState<'params' | 'cssVars'>('params');
  const values = colors[resolved];

  return (
    <div className="min-h-screen">
      <header className="bg-background/80 sticky top-0 z-10 border-b backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-6">
          <a href="#top" className="flex items-center gap-2 font-semibold">
            <span className="bg-primary text-primary-foreground grid size-6 place-items-center rounded-sm font-mono text-xs">wt</span>
            widgetstools
            <span className="text-muted-foreground font-normal">/ design system</span>
          </a>
          <nav className="text-muted-foreground hidden gap-5 text-sm md:flex">
            {['color', 'type', 'components', 'grid'].map((s) => (
              <a key={s} href={`#${s}`} className="hover:text-foreground capitalize transition-colors">
                {s}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <SchemeSwitcher scheme={scheme} onChange={setScheme} />
            <Avatar>
              <AvatarFallback>AR</AvatarFallback>
            </Avatar>
          </div>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-6xl px-6">
        <div className="grid items-center gap-10 py-16 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <Badge variant="outline" className="font-mono">
              v0.1 · shadcn/ui compatible
            </Badge>
            <h1 className="mt-5 text-5xl font-semibold tracking-tight">
              Precise by default.
              <br />
              <span className="text-primary-text">Built for data.</span>
            </h1>
            <p className="text-muted-foreground mt-5 max-w-lg text-base leading-relaxed">
              One set of tokens for dense trading screens: shadcn/ui variables for every component, Tailwind v4 utilities,
              and matching AG Grid themes, in light and dark.
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              {['OKLCH colors', '2px corners', 'Geist & Geist Mono', 'Tabular numbers', 'AG Grid params theme'].map((t) => (
                <Badge key={t} variant="secondary">
                  {t}
                </Badge>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {(['light', 'dark'] as const).map((mode) => (
              <div key={mode} className={cn(mode, 'bg-background text-foreground space-y-3 rounded-md border p-3')}>
                <div className="text-muted-foreground flex items-center justify-between font-mono text-[11px] uppercase">
                  {mode}
                  <span className="bg-positive size-1.5 rounded-full" />
                </div>
                {TICKERS.map((t) => (
                  <Ticker key={t.symbol} {...t} />
                ))}
                <Button size="sm" className="w-full">
                  Trade
                </Button>
              </div>
            ))}
          </div>
        </div>

        <Section id="color" eyebrow="01 · Color" title="Semantic tokens">
          <p className="text-muted-foreground -mt-4 mb-8 max-w-2xl text-sm">
            Components use these names, never raw colors. They are shadcn's variables plus chrome, status and trading colors, and
            each one is also a Tailwind color: <code className="font-mono text-foreground">bg-card</code>,{' '}
            <code className="font-mono text-foreground">text-positive</code>. Values shown for {resolved} mode.
          </p>
          <div className="space-y-10">
            {COLOR_GROUPS.map((g) => (
              <div key={g.title} className="grid gap-4 md:grid-cols-[200px_1fr]">
                <div>
                  <div className="text-sm font-medium">{g.title}</div>
                  <div className="text-muted-foreground mt-1 text-xs">{g.note}</div>
                </div>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                  {g.tokens.map((t) => (
                    <Swatch key={t} token={t} value={values[t]} />
                  ))}
                </div>
              </div>
            ))}
            <div className="grid gap-4 md:grid-cols-[200px_1fr]">
              <div>
                <div className="text-sm font-medium">Palette</div>
                <div className="text-muted-foreground mt-1 text-xs">Raw ramps behind the tokens</div>
              </div>
              <div className="space-y-2">
                {RAMPS.map((name) => (
                  <div key={name} className="flex items-center gap-3">
                    <div className="text-muted-foreground w-14 font-mono text-[11px]">{name}</div>
                    <div className="flex h-7 flex-1 overflow-hidden rounded-md border">
                      {Object.entries(palette[name]).map(([step, v]) => (
                        <div key={step} className="flex-1" style={{ background: v }} title={`${name}-${step}: ${v}`} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Section>

        <Section id="type" eyebrow="02 · Type" title="Geist, tuned for numbers">
          <div className="divide-y rounded-md border">
            {TYPE_SCALE.map((t) => (
              <div key={t.label} className="grid items-baseline gap-2 px-5 py-4 md:grid-cols-[160px_1fr]">
                <div className="text-muted-foreground font-mono text-xs">{t.label}</div>
                <div className={t.cls}>{t.sample}</div>
              </div>
            ))}
          </div>
        </Section>

        <Section id="components" eyebrow="03 · Components" title="shadcn/ui, on these tokens">
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Buttons</CardTitle>
                <CardDescription>Every shadcn variant and size. Corners are 2px.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Button>Primary</Button>
                  <Button variant="secondary">Secondary</Button>
                  <Button variant="outline">Outline</Button>
                  <Button variant="ghost">Ghost</Button>
                  <Button variant="destructive">Cancel all</Button>
                  <Button variant="link">Link</Button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm">
                    <Plus /> New order
                  </Button>
                  <Button size="sm" variant="outline">
                    <Download /> Export
                  </Button>
                  <Button size="lg">Large</Button>
                  <Button size="icon" variant="outline" aria-label="Notifications">
                    <Bell />
                  </Button>
                  <Button disabled>Disabled</Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Pills & avatars</CardTitle>
                <CardDescription>The only round shapes.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Badge>Filled</Badge>
                  <Badge variant="secondary">New</Badge>
                  <Badge variant="positive">Buy</Badge>
                  <Badge variant="negative">Sell</Badge>
                  <Badge variant="warning">Pending</Badge>
                  <Badge variant="outline">Day</Badge>
                </div>
                <div className="flex -space-x-2">
                  {['AR', 'KS', 'MJ', 'PL'].map((i) => (
                    <Avatar key={i} className="ring-background ring-2">
                      <AvatarFallback>{i}</AvatarFallback>
                    </Avatar>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>New order</CardTitle>
                <CardDescription>Inputs, labels and switches.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="sym" className="text-sm font-medium">
                    Symbol
                  </label>
                  <div className="relative">
                    <Search className="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
                    <Input id="sym" placeholder="AAPL" className="pl-8" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label htmlFor="qty" className="text-sm font-medium">
                      Quantity
                    </label>
                    <Input id="qty" defaultValue="100" className="font-mono tabular-nums" />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="px" className="text-sm font-medium">
                      Limit
                    </label>
                    <Input id="px" defaultValue="228.50" aria-invalid className="font-mono tabular-nums" />
                  </div>
                </div>
                <p className="text-destructive text-xs">Limit is more than 10% from the market.</p>
                <div className="flex items-center justify-between">
                  <label htmlFor="n" className="text-sm">
                    Notify on fill
                  </label>
                  <Switch id="n" checked={notify} onCheckedChange={setNotify} aria-label="Notify on fill" />
                </div>
                <div className="flex items-center justify-between">
                  <label htmlFor="c" className="text-sm">
                    Compact rows
                  </label>
                  <Switch id="c" checked={compact} onCheckedChange={setCompact} aria-label="Compact rows" />
                </div>
              </CardContent>
              <CardFooter className="gap-2">
                <Button className="bg-positive hover:bg-positive/90 flex-1 text-white dark:text-black">Buy</Button>
                <Button className="bg-negative hover:bg-negative/90 flex-1 text-white dark:text-black">Sell</Button>
              </CardFooter>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Shape</CardTitle>
                <CardDescription>
                  Every <code className="font-mono">rounded-*</code> utility resolves to <code className="font-mono">--radius</code> (2px).
                  Only <code className="font-mono">rounded-full</code> stays round.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-3 gap-4 sm:grid-cols-6">
                {['rounded-sm', 'rounded-md', 'rounded-lg', 'rounded-xl', 'rounded-2xl', 'rounded-full'].map((r) => (
                  <div key={r} className="text-center">
                    <div className={cn('bg-primary/15 border-primary/40 mx-auto size-14 border', r)} />
                    <div className="text-muted-foreground mt-2 font-mono text-[11px]">{r}</div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </Section>

        <Section id="grid" eyebrow="04 · Data grid" title="AG Grid, same tokens">
          <div className="-mt-4 mb-5 flex flex-wrap items-center justify-between gap-4">
            <p className="text-muted-foreground max-w-2xl text-sm">
              <span className="text-foreground font-medium">Parameters</span> builds light and dark modes from fixed token
              values. <span className="text-foreground font-medium">CSS variables</span> reads the shadcn variables, so it follows
              any shadcn theme. Both switch with the toggle above.
            </p>
            <div role="radiogroup" aria-label="AG Grid theme" className="bg-muted flex rounded-md p-0.5">
              {(
                [
                  ['params', 'Parameters'],
                  ['cssVars', 'CSS variables'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={themeKind === k}
                  onClick={() => setThemeKind(k)}
                  className={cn(
                    'text-muted-foreground h-7 rounded-sm px-3 text-xs font-medium',
                    themeKind === k && 'bg-background text-foreground shadow-sm',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="h-[560px]">
            <OrdersGrid themeKind={themeKind} />
          </div>
        </Section>

        <footer className="text-muted-foreground border-t py-10 font-mono text-xs">@widgetstools/design-system · 0.1.0</footer>
      </main>
    </div>
  );
}
