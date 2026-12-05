# Lucknow: equity trading demo

A small but realistic equity trading backend in Java 21, plus React UI components for it (npm packages
under the `@widgetstools` scope). The backend covers market data, an order management system (OMS)
with pre-trade risk checks, a matching engine, live positions and P&L. Services talk over Kafka
(Redpanda), store records in MongoDB, and Deephaven turns the event streams into live tables.

**Documentation**

- [Architecture](docs/architecture.md): components, topics, order lifecycle, risk checks, matching rules,
  threading and design decisions, with diagrams.
- [Tutorial](docs/tutorial.md): set up and run everything step by step, place trades, follow events
  through Redpanda, Deephaven and MongoDB, read the code path of an order, and extend the system.

```
               REST (8090)
 bots / UI ───────────────► OMS ──── exchange.commands ───► Matching engine
                             ▲  │                               │    ▲
                             │  └─ orders.events, executions    │    │
                             │         │       │                │    │
                exchange.reports ◄─────┼───────┼────────────────┘    │
                             │         ▼       ▼                     │
 Market data sim ── md.quotes ──► Deephaven (blotters, P&L)          │
        │                                                            │
        └───────────────────────────── md.quotes ────────────────────┘
 MongoDB: securities, accounts, orders, executions
```

## Repository layout

```
lucknow/
├── server/                  Backend: everything that runs on the server side
│   ├── pom.xml              Maven parent; lists the modules below
│   ├── common/              Shared event types, topic names, Kafka/MongoDB helpers, reference data
│   ├── marketdata-sim/      Market data simulator service
│   ├── oms/                 Order management system service (REST API)
│   ├── matching-engine/     Matching engine service
│   ├── bots/                Demo order traffic
│   ├── deephaven/app.d/     Deephaven script: live blotters, positions, P&L
│   ├── scripts/             start.sh and stop.sh for the services
│   └── logs/                Service logs and PIDs (created at run time, not in git)
├── packages/                npm packages for UI components (npm workspaces, scope @widgetstools)
│   ├── design-system/       @widgetstools/design-system: tokens, shadcn/Tailwind CSS, AG Grid themes
│   └── datagrid/            @widgetstools/datagrid: AG Grid Enterprise in React, with toolbars
├── package.json             npm workspace root for packages/
└── docs/                    Architecture guide and tutorial
```

Every backend command (`mvn`, `scripts/...`) runs from `server/`; npm commands run from the repo root
(see [UI packages](#ui-packages)). Each Maven module follows the standard
layout: `src/main/java` for code, `src/test/java` for tests, all under the `com.lucknow` package.

| Module (in `server/`) | What it does |
|---|---|
| `common` | Event records, topic names, Kafka and MongoDB helpers, reference data (20 stocks, 4 accounts) |
| `marketdata-sim` | Random-walk prices for every stock; publishes top-of-book quotes every 100 ms |
| `oms` | REST API, order lifecycle, risk checks, cash and positions, kill switch; saves to MongoDB |
| `matching-engine` | Order book per symbol with price-time priority, plus fills against the simulated market |
| `bots` | Demo traffic: random orders and cancels through the REST API |
| `deephaven/app.d` | Deephaven script with the live tables (loaded automatically at startup) |

## How it works

- **Order lifecycle**: `PENDING_NEW → NEW → PARTIALLY_FILLED → FILLED`, or `PENDING_CANCEL → CANCELLED`, or
  `REJECTED`. The OMS publishes a full snapshot of the order to `orders.events` on every change.
- **Risk checks** (in the OMS, before anything reaches the exchange): kill switch, known account and symbol,
  lot and tick size, limit price within 10% of the market, max order size and value per account,
  buying power (open buy orders reserve cash), and a max position per symbol.
- **Matching**: an incoming order matches the better of (a) client orders resting on the book and
  (b) "street" liquidity from the latest quote, which stands in for the rest of the market. The book
  wins ties. Resting orders also fill when the quote moves through their price. An account never trades
  with itself: the resting order is cancelled instead (self-trade prevention).
- **Threading**: the OMS runs all state changes on one thread (HTTP requests use virtual threads and hand
  work to it), and the matching engine is single-threaded. Neither needs locks.
- **State is in memory.** On restart, each service starts empty and reads only new Kafka messages, so an
  old order is never replayed. MongoDB and the Kafka topics keep the history.

## Run it

Needs the Docker stack in `~/docker/deephaven-stack` (Deephaven, Redpanda, MongoDB) running, Java 21 and Maven.

```bash
colima start deephaven
```

```bash
cd ~/docker/deephaven-stack && docker compose up -d
```

```bash
cd server
```

```bash
mvn -q package
```

```bash
scripts/start.sh
```

`start.sh` starts the matching engine, OMS, market data simulator and bots in the background
(logs in `server/logs/`). Use `scripts/start.sh --no-bots` for a quiet market, and `scripts/stop.sh` to stop.

- OMS API: http://localhost:8090/api
- Deephaven: http://localhost:10000/ide/ → **Panels**: `orders`, `open_orders`, `fills`, `positions`,
  `pnl_by_account`, `quotes`, `quote_history`, `symbol_activity`, `rejected_orders`, `order_status_counts`
- Redpanda Console (topics and messages): http://localhost:8080

Environment variables (all optional): `KAFKA_BOOTSTRAP` (default `localhost:19092`), `MONGO_URI`
(`mongodb://localhost:27017`), `MONGO_DB` (`lucknow`), `OMS_PORT` (`8090`), `TICK_MS` (`100`),
`TIME_SCALE` (`300`, simulated seconds per real second), `BOT_RATE` (`20` orders/s), `OMS_URL`.

## API

| Method | Path | |
|---|---|---|
| POST | `/api/orders` | New order. 201 when accepted, 422 with `reason` when rejected by risk |
| DELETE | `/api/orders/{id}` | Cancel (202; the order goes to `PENDING_CANCEL`, then `CANCELLED`) |
| GET | `/api/orders/{id}` | One order |
| GET | `/api/orders?account=&open=true&limit=200` | Orders, newest first |
| GET | `/api/positions?account=` | Positions marked to the live mid |
| GET | `/api/accounts` | Cash, buying power, equity, P&L and limits per account |
| GET | `/api/quotes` · `/api/securities` | Latest quotes · securities master |
| POST | `/api/admin/kill-switch` | `{"enabled": true}` blocks new orders and cancels all open ones |
| GET | `/api/health` | Status, kill switch, open order count |

```bash
curl -s -XPOST localhost:8090/api/orders -d '{"account":"ACC-ALPHA","symbol":"AAPL","side":"BUY","qty":100,"limitPrice":228.50}'
```

```bash
curl -s -XPOST localhost:8090/api/orders -d '{"account":"ACC-BETA","symbol":"MSFT","side":"SELL","qty":200}'
```

Order fields: `account`, `symbol`, `side` (`BUY`/`SELL`), `qty`, optional `limitPrice` (no price means
`MARKET`), `type`, `tif` (`DAY`/`IOC`; market orders are always IOC), `clientOrderId`.

Accounts: `ACC-ALPHA`, `ACC-BETA`, `ACC-GAMMA`, `BOT-MM` (seeded into MongoDB `lucknow.accounts`;
edit limits there and restart the OMS).

## Kafka topics

All keyed by symbol, one partition each, JSON values.

| Topic | Producer → consumer | Record |
|---|---|---|
| `md.quotes` | market data sim → OMS, engine, Deephaven | `Quote` |
| `exchange.commands` | OMS → engine | `ExchangeCommand` (NEW / CANCEL) |
| `exchange.reports` | engine → OMS | `ExchangeReport` (ACK / FILL / CANCELLED / REJECTED / CANCEL_REJECTED) |
| `orders.events` | OMS → Deephaven | `OrderEvent` (full snapshot) |
| `executions` | OMS → Deephaven | `Execution` |

## UI packages

`packages/` holds the React components, one npm package each, published under the `@widgetstools`
scope. The repo root is an npm workspace, so one install covers them all (needs Node 20.19 or later).

| Package | What it is |
|---|---|
| [`@widgetstools/design-system`](packages/design-system/README.md) | Light and dark design tokens (OKLCH, 2px corners, Geist), compatible with shadcn/ui and Tailwind v4, plus AG Grid themes built from the same tokens |
| [`@widgetstools/datagrid`](packages/datagrid/README.md) | A vanilla AG Grid Enterprise grid in a React component, with main, format, quick filter and edit toolbars, an optional custom toolbar, and a grid that fills the remaining space |
| [`@widgetstools/grid-config`](packages/grid-config/README.md) | Grid Studio's layout model: the layout schema and its migrations, the typed operations that change it, and the layout controller with draft and undo. No React, no DOM |
| [`@widgetstools/datagrid-studio`](packages/datagrid-studio/README.md) | Grid Studio's editors (column sheet, rules, filters, alerts, calculated columns, grid options, command palette, assistant panel), built from shadcn/ui and loaded only when opened |
| [`@widgetstools/grid-mcp`](packages/grid-mcp/README.md) | An MCP server (and VS Code extension) that edits `seed.json` and layout files with typed operations and drives a running dev grid. Development only |
| [`@widgetstools/grid-assistant`](packages/grid-assistant/README.md) | The assistant's server endpoint: asks Claude for layout changes and streams back proposals to preview and apply; the API key stays on the server |

```bash
npm install
```

```bash
npm run dev:design-system
```

```bash
npm run dev:datagrid
```

```bash
npm test
```

`npm run build`, `npm test` and `npm run typecheck` at the root run in every package.

```bash
npm run check:budgets
```

After a build, holds the grid packages to their budgets (`scripts/check-budgets.mjs`): lines of
source per package, the gzipped size of what an app loads with the grid (`datagrid.js`,
`datagrid.css`, `grid-config.js`), and that the studio, CodeMirror, the options catalogue and the
assistant stay out of the grid's own bundle and load only when opened.

CI (`.github/workflows/ci.yml`) runs the build, typecheck, tests (with the browser tests' timing
budgets and accessibility checks) and the budget check on every push and pull request, on macOS, as
the reference screenshots are Chromium on macOS. The assistant's eval against the Claude API costs
money, so it runs only when started by hand (Run workflow, with "eval" ticked) and needs an
`ANTHROPIC_API_KEY` secret.

## Tests

Backend:

```bash
cd server && mvn test
```

Covers matching (price-time priority, partial fills, street liquidity, quote-driven fills, cancels,
self-trade prevention) and the OMS (routing, risk rejects, fills and positions, kill switch).
