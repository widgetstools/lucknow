# Architecture

This document describes how the Lucknow trading backend is built: the services, how they talk to each
other, how an order moves through the system, and the design decisions behind it. For a hands-on guide
to running it, see the [tutorial](tutorial.md).

- [1. The system at a glance](#1-the-system-at-a-glance)
- [2. Components](#2-components)
- [3. Messaging: Kafka topics](#3-messaging-kafka-topics)
- [4. Life of an order](#4-life-of-an-order)
- [5. Order states](#5-order-states)
- [6. Pre-trade risk checks](#6-pre-trade-risk-checks)
- [7. Matching](#7-matching)
- [8. Positions, cash and P&L](#8-positions-cash-and-pl)
- [9. Threading and performance](#9-threading-and-performance)
- [10. Data model](#10-data-model)
- [11. Storage](#11-storage)
- [12. Deployment](#12-deployment)
- [13. Design decisions and limits](#13-design-decisions-and-limits)

---

## 1. The system at a glance

Lucknow simulates the core of an equity broker and the exchange it trades on. Four Java services, each
a separate process, communicate only through Kafka topics (served by Redpanda). MongoDB holds reference
data and a record of every order and fill. Deephaven reads the same topics and turns them into live
tables: blotters, positions and P&L.

```mermaid
flowchart LR
    client["Clients<br/>curl · bots · UI"]

    subgraph java["Java services (host JVMs)"]
        oms["OMS<br/>REST :8090<br/>risk · orders · positions"]
        engine["Matching engine<br/>order books"]
        md["Market data<br/>simulator"]
        bots["Bots<br/>demo traffic"]
    end

    subgraph infra["Docker (Colima VM)"]
        kafka[("Redpanda<br/>Kafka API")]
        mongo[("MongoDB")]
        dh["Deephaven<br/>live tables :10000"]
        console["Redpanda Console<br/>:8080"]
    end

    client -- HTTP --> oms
    bots -- HTTP --> oms
    md -- quotes --> kafka
    oms <-- "commands · reports · events" --> kafka
    engine <-- "commands · reports · quotes" --> kafka
    oms -- "orders · executions" --> mongo
    md -. "reads reference data" .-> mongo
    kafka --> dh
    kafka --> console
```

What each part is responsible for:

| Part | Role | In a real firm this would be |
|---|---|---|
| Market data simulator | Invents prices for 20 stocks and publishes bid/ask quotes | A market data feed from exchanges or a vendor |
| OMS | Accepts orders, checks risk, tracks order state, cash and positions | The broker's order management system |
| Matching engine | Matches buyers with sellers | The exchange (and, here, the rest of the market) |
| Bots | Send random orders so there is activity | Other traders |
| Deephaven | Live analytics on the event streams | Blotters, risk and P&L dashboards |
| MongoDB | Reference data and records | The firm's databases and books and records |
| Redpanda | Carries every event between services | The firm's messaging bus |

## 2. Components

### Maven modules

```mermaid
flowchart TB
    common["common<br/>events · topics · Kafka/Mongo helpers · reference data"]
    md["marketdata-sim"]
    oms["oms"]
    engine["matching-engine"]
    bots["bots"]
    md --> common
    oms --> common
    engine --> common
    bots --> common
```

Every service module depends only on `common`, never on another service. They share message formats,
not code paths, so each service can be restarted, replaced or scaled on its own.

| Module | Main class | Key classes |
|---|---|---|
| `common` | – | `Topics`, `Kafka`, `Json`, `Env`, `RefData`, event records (`Quote`, `ExchangeCommand`, `ExchangeReport`, `OrderEvent`, `Execution`), `Model` enums |
| `marketdata-sim` | `MarketDataSimulator` | – |
| `oms` | `OmsMain` | `OrderManager`, `RiskChecks`, `Portfolio`, `Order`, `Store`, `Outbox` |
| `matching-engine` | `EngineMain` | `MatchingEngine`, `OrderBook` |
| `bots` | `BotsMain` | – |
| `deephaven/app.d` | `trading.py` | Deephaven script, not a Maven module |

All of these live under [`server/`](../server), with the parent `pom.xml` and the `scripts/` folder.

### Market data simulator

- Loads the securities master from MongoDB (seeding the defaults on first run).
- Every `TICK_MS` (100 ms) it moves each stock's mid price one step of a random walk:
  `mid × exp(σ·Z − σ²/2)`, where `Z` is a standard normal draw and `σ` is the stock's annual volatility
  scaled to one tick. `TIME_SCALE` (default 300) speeds up time so prices move visibly: each real second
  is five minutes of market time.
- Bid and ask sit about 2 basis points either side of the mid (at least one tick), rounded to the tick size.
- Sizes are random, 100 to 2,000 shares. The last-trade price changes on about a quarter of ticks.
- Publishes a `Quote` per stock per tick to `md.quotes`: about 200 messages a second.

### OMS (order management system)

- REST API (Javalin, port 8090) for orders, positions, accounts, quotes and admin.
- Runs every request through the [risk checks](#6-pre-trade-risk-checks). Rejected orders get a reason
  and never reach the exchange.
- Sends accepted orders to the engine as `ExchangeCommand`s and processes the `ExchangeReport`s that come
  back, updating each order's state.
- Keeps each account's cash, positions and open-order exposure up to date with every fill.
- Publishes a full `OrderEvent` snapshot after every change, and an `Execution` per fill.
- Writes orders and executions to MongoDB on a background thread.
- Kill switch: blocks new orders and cancels every open one.

### Matching engine

- One `OrderBook` per symbol, matched by price, then time.
- Also fills against **street liquidity**: the latest quote's bid/ask and sizes stand in for the rest of
  the market, so a single user can trade without a counterparty.
- Fills resting orders when the market moves through their price.
- Self-trade prevention: an account never trades with itself.
- Logs throughput and OMS-to-engine latency every 10 seconds.

### Bots

Send orders through the REST API at `BOT_RATE` per second (default 20), using the latest quotes:

| Share | Order |
|---|---|
| 10% | Market orders |
| 25% | Limit orders priced to cross the spread (they trade at once) |
| 65% | Limit orders a little away from the mid (they rest on the book); 10% of limit orders are IOC |

Every 2 seconds they cancel about a fifth of the open orders so the book does not grow forever. Order
sizes are 100 to 1,000 shares, so the smaller accounts sometimes hit their limits; those rejects are
intentional and show the risk checks working.

### Deephaven views

`server/deephaven/app.d/trading.py` runs inside Deephaven at startup (application mode) and exports these tables:

| Table | Built from | Shows |
|---|---|---|
| `quotes` | `md.quotes` | Latest quote per symbol, with mid and spread in bps |
| `quote_history` | `md.quotes` | Last 200,000 quotes, for charts |
| `order_events` | `orders.events` | Every order snapshot ever published |
| `orders` | `order_events` | Latest state of each order, newest first (the order blotter) |
| `open_orders` | `orders` | Orders still working |
| `rejected_orders` | `orders` | Rejected orders and why |
| `order_status_counts` | `orders` | Number of orders in each state |
| `fills` | `executions` | Every fill, newest first |
| `positions` | `executions` + `quotes` | Net quantity, cash flow, live mark and P&L per account and symbol |
| `pnl_by_account` | `positions` | P&L and traded value per account |
| `symbol_activity` | `executions` + `quotes` | Filled quantity, VWAP and fill counts per symbol |

```mermaid
flowchart LR
    tq["md.quotes"] --> quotes & quote_history
    te["orders.events"] --> order_events --> orders
    orders --> open_orders & rejected_orders & order_status_counts
    tx["executions"] --> fills
    tx --> positions
    quotes --> positions --> pnl_by_account
    tx --> symbol_activity
    quotes --> symbol_activity
```

## 3. Messaging: Kafka topics

All messages are JSON, keyed by symbol. Each topic has a single partition, so every consumer sees every
message on it in the order it was written.

```mermaid
flowchart LR
    md["Market data sim"] -- "md.quotes" --> oms["OMS"]
    md -- "md.quotes" --> eng["Matching engine"]
    md -- "md.quotes" --> dh["Deephaven"]
    oms -- "exchange.commands" --> eng
    eng -- "exchange.reports" --> oms
    oms -- "orders.events" --> dh
    oms -- "executions" --> dh
```

| Topic | From → to | Message | When |
|---|---|---|---|
| `md.quotes` | simulator → OMS, engine, Deephaven | `Quote` | Every tick, per symbol |
| `exchange.commands` | OMS → engine | `ExchangeCommand` | An order passes risk (`NEW`), or a cancel is requested (`CANCEL`) |
| `exchange.reports` | engine → OMS | `ExchangeReport` | The engine acknowledges, fills, cancels or rejects |
| `orders.events` | OMS → Deephaven | `OrderEvent` | After every change to an order |
| `executions` | OMS → Deephaven | `Execution` | Once per fill |

Why the OMS republishes instead of letting Deephaven read the engine's reports directly: the OMS is the
**system of record** for orders. It adds what the exchange does not know (risk rejects, the client order
id, average price, account cash) and publishes one clean, complete view for everyone downstream.

## 4. Life of an order

### A limit order that fills

```mermaid
sequenceDiagram
    autonumber
    actor C as Client
    participant O as OMS
    participant K as Redpanda
    participant E as Matching engine
    participant M as MongoDB
    participant D as Deephaven

    C->>O: POST /api/orders {BUY 100 AAPL @ 228.50}
    O->>O: Risk checks pass, reserve buying power
    O->>K: orders.events (PENDING_NEW)
    O->>K: exchange.commands (NEW)
    O-->>C: 201 Created {status: PENDING_NEW}
    O--)M: save order
    K->>E: NEW
    E->>E: Match against book and street liquidity
    E->>K: exchange.reports (ACK)
    E->>K: exchange.reports (FILL 100 @ 228.48)
    K->>O: ACK
    O->>K: orders.events (NEW)
    K->>O: FILL
    O->>O: Update avg price, position, cash, release reservation
    O->>K: executions
    O->>K: orders.events (FILLED)
    O--)M: save order and execution
    K->>D: orders.events, executions
    D->>D: Update orders, fills, positions, P&L
```

The REST call returns as soon as the order is accepted (`PENDING_NEW`). Fills arrive asynchronously, as
on a real exchange; the client polls `GET /api/orders/{id}` or watches the event stream.

### A rejected order

```mermaid
sequenceDiagram
    actor C as Client
    participant O as OMS
    participant K as Redpanda
    C->>O: POST /api/orders {BUY 100 AAPL @ 999.00}
    O->>O: Risk check fails: price more than 10% from market
    O->>K: orders.events (REJECTED, reason)
    O-->>C: 422 {status: REJECTED, reason: "..."}
    Note over O,K: Nothing is sent to the exchange
```

### A cancel

```mermaid
sequenceDiagram
    actor C as Client
    participant O as OMS
    participant K as Redpanda
    participant E as Matching engine
    C->>O: DELETE /api/orders/O7759-12
    O->>K: orders.events (PENDING_CANCEL)
    O->>K: exchange.commands (CANCEL)
    O-->>C: 202 Accepted {status: PENDING_CANCEL}
    K->>E: CANCEL
    alt order still on the book
        E->>K: exchange.reports (CANCELLED)
        K->>O: CANCELLED
        O->>O: Release reserved buying power
        O->>K: orders.events (CANCELLED)
    else already filled
        E->>K: exchange.reports (CANCEL_REJECTED)
        Note over O: The order's FILL report already arrived,<br/>so the order is FILLED and the cancel is ignored
    end
```

A cancel is a **request**: the order may fill before the exchange sees it. That race exists on every
real exchange, and the OMS handles both outcomes.

## 5. Order states

```mermaid
stateDiagram-v2
    [*] --> REJECTED: risk check fails
    [*] --> PENDING_NEW: risk checks pass
    PENDING_NEW --> NEW: ACK
    PENDING_NEW --> REJECTED: exchange rejects
    NEW --> PARTIALLY_FILLED: FILL, some left
    NEW --> FILLED: FILL, none left
    PARTIALLY_FILLED --> PARTIALLY_FILLED: FILL, some left
    PARTIALLY_FILLED --> FILLED: FILL, none left
    NEW --> CANCELLED: IOC/market remainder, or self-trade prevention
    PARTIALLY_FILLED --> CANCELLED: IOC/market remainder, or self-trade prevention
    NEW --> PENDING_CANCEL: cancel requested
    PARTIALLY_FILLED --> PENDING_CANCEL: cancel requested
    PENDING_CANCEL --> CANCELLED: CANCELLED
    PENDING_CANCEL --> FILLED: fill wins the race
    PENDING_CANCEL --> NEW: CANCEL_REJECTED, no fills
    PENDING_CANCEL --> PARTIALLY_FILLED: CANCEL_REJECTED, some fills
    FILLED --> [*]
    CANCELLED --> [*]
    REJECTED --> [*]
```

`PENDING_NEW`, `NEW`, `PARTIALLY_FILLED` and `PENDING_CANCEL` are **open** states: the order still
reserves buying power and position capacity. `FILLED`, `CANCELLED` and `REJECTED` are final.

Every snapshot carries a `version` that goes up by one with each change, so consumers can tell which of
two snapshots is newer.

## 6. Pre-trade risk checks

`RiskChecks.check` runs in this order and stops at the first failure. The reason text is returned to the
client and stored on the order.

```mermaid
flowchart TD
    start(["New order"]) --> ks{"Kill switch on?"}
    ks -- yes --> rej(["REJECTED"])
    ks -- no --> ref{"Side given, account<br/>and symbol known?"}
    ref -- no --> rej
    ref -- yes --> qty{"qty > 0 and a<br/>multiple of lot size?"}
    qty -- no --> rej
    qty -- yes --> type{"Order type"}
    type -- LIMIT --> lp{"Price > 0, on tick, within<br/>10% of market mid?"}
    type -- MARKET --> mq{"Quote available?"}
    lp -- no --> rej
    mq -- no --> rej
    lp -- yes --> size
    mq -- yes --> size{"qty ≤ max order size and<br/>value ≤ max order value?"}
    size -- no --> rej
    size -- yes --> bp{"BUY: value ≤ buying power?"}
    bp -- no --> rej
    bp -- yes --> pos{"Projected position<br/>within limit?"}
    pos -- no --> rej
    pos -- yes --> ok(["Accepted: PENDING_NEW"])
```

| Check | Rule | Example reject reason |
|---|---|---|
| Kill switch | Off | `Kill switch is on: all new orders are blocked` |
| Reference data | Account and symbol exist; side given | `Unknown symbol ZZZZ` |
| Quantity | Positive, multiple of lot size | `qty must be positive` |
| Price (limit) | Positive, on the tick size, within 10% of the mid | `limitPrice 999.00 is more than 10% away from the market (232.39)` |
| Price (market) | A quote exists to price it | `No market price for AAPL yet` |
| Order size | `qty ≤ maxOrderQty` | `qty 60000 exceeds the account's max order size 50000` |
| Order value | `qty × price ≤ maxOrderNotional` | `Order value 4557207 exceeds the account's max order value 500000` |
| Buying power | Buys only: value ≤ cash − cash reserved by open buys | `Insufficient buying power: order needs 45000, available 10000` |
| Position limit | \|position + open orders on that side + this order\| ≤ `maxPositionQty` | `Position would reach 210000, over the account's limit of 200000` |

The "price" used for value and buying power is the limit price, or for market orders the ask plus a 2%
buffer (buys) or the bid (sells). Selling short is allowed, within the position limit.

**Reservations.** When an order is accepted, its quantity (and, for buys, its value) is reserved against
the account. Fills and cancels release it. This stops an account from sending ten orders that each pass
on their own but together exceed its limits.

Account limits (seeded into MongoDB `lucknow.accounts`):

| Account | Starting cash | Max order qty | Max order value | Max position |
|---|---:|---:|---:|---:|
| ACC-ALPHA | 10,000,000 | 50,000 | 2,000,000 | 200,000 |
| ACC-BETA | 5,000,000 | 20,000 | 1,000,000 | 100,000 |
| ACC-GAMMA | 2,000,000 | 10,000 | 500,000 | 50,000 |
| BOT-MM | 50,000,000 | 100,000 | 5,000,000 | 500,000 |

## 7. Matching

### The order book

Each symbol has two sides. Each side is a sorted map from price to a FIFO queue of orders:

```
             ASKS (lowest first)
   228.56 │ S-31 300
   228.54 │ S-12 100 → S-40 500        ← best ask; S-12 arrived first
 ─────────┼──────────────────────────
   228.50 │ B-07 200 → B-19 100        ← best bid
   228.47 │ B-33 400
             BIDS (highest first)
```

Prices are stored as whole numbers of 1/10,000 (`228.54` → `2285400`), so comparisons are exact; floating
point is never compared for equality.

### Two sources of liquidity

An incoming order can trade with:

1. **The book**: other clients' resting orders. Both sides get a fill (`liquidity = BOOK`).
2. **The street**: the latest quote's bid and ask, up to their sizes (`liquidity = STREET`). This
   represents everyone else in the market. Each quote's size can be used once; the next quote resets it.

At each step the engine takes whichever source offers the better price. If they are equal, the book wins.

```mermaid
flowchart TD
    new(["NEW order arrives"]) --> ack["Send ACK"]
    ack --> loop{"Quantity left?"}
    loop -- no --> done(["Done: fully filled"])
    loop -- yes --> look["Find best book price and<br/>street price on the other side"]
    look --> self{"Best book order from<br/>the same account?"}
    self -- yes --> stp["Cancel that resting order<br/>(self-trade prevention)"] --> loop
    self -- no --> cross{"Does either price<br/>cross our limit?"}
    cross -- no --> rest
    cross -- yes --> which{"Street price strictly<br/>better than book?"}
    which -- "no: book" --> fb["Fill both orders at the<br/>resting order's price"] --> loop
    which -- "yes: street" --> fs["Fill at the street price,<br/>use up street size"] --> loop
    rest{"MARKET or IOC?"}
    rest -- yes --> cxl(["CANCELLED: remainder"])
    rest -- no --> book(["Rest on the book"])
```

**Trade price.** A book trade happens at the resting order's price (the order that was there first sets
the price). A street fill happens at the quote's ask (for buys) or bid (for sells). A buy limit at 228.60
against an ask of 228.54 fills at 228.54: the buyer gets the better price.

**When the market moves.** On every new quote, the engine checks the book: resting buys priced at or above
the new ask, and resting sells at or below the new bid, are filled against the street, best price first.
This is how a passive order eventually fills when the market comes to it.

### Report sequence

For every `NEW` command the engine always sends an `ACK` first, then zero or more `FILL`s, then possibly a
`CANCELLED` for an IOC or market remainder. A `FILL` carries `lastQty`, `lastPx` and `leavesQty` (quantity
still open), plus the contra order id for book trades.

## 8. Positions, cash and P&L

The OMS updates each account on every fill:

```
BUY  q @ p:  position += q,  cash -= q × p
SELL q @ p:  position -= q,  cash += q × p
```

and values positions at the live mid:

```
market value = Σ position × mid
equity       = cash + market value
P&L          = equity − starting cash
```

This P&L includes both realized and unrealized P&L. Deephaven computes the same figure per symbol:

```
CashFlow     = Σ −(signed qty × price)        over all fills
MarketValue  = net qty × current mid
PnL          = CashFlow + MarketValue
```

Example: buy 100 at 100.00 and sell 60 at 101.00. CashFlow = −10,000 + 6,060 = −3,940. Net position 40;
with the mid at 102.00, MarketValue = 4,080, so PnL = 140. That is 60 realized (60 × 1.00) plus 80
unrealized (40 × 2.00).

## 9. Threading and performance

### OMS: one thread owns all state

```mermaid
flowchart LR
    subgraph http["HTTP: virtual threads, one per request"]
        r1["POST /orders"]
        r2["DELETE /orders/id"]
        r3["GET /positions"]
    end
    subgraph kafka["oms-kafka thread"]
        poll["poll() quotes and reports"]
    end
    core[["oms-core thread<br/>OrderManager<br/>orders · portfolios · risk"]]
    qmap[("quotes map<br/>concurrent")]
    writer[["mongo-writer thread"]]
    prod["Kafka producer<br/>(thread-safe, batched)"]

    r1 & r2 & r3 -- "submit task, wait for result" --> core
    poll -- "reports: submit task" --> core
    poll -- "quotes: write directly" --> qmap
    core -- reads --> qmap
    core --> prod
    core -- "queue writes" --> writer
```

- **One owner thread.** Every change to orders, cash and positions runs on the `oms-core` thread, one task
  at a time. There are no locks, races or deadlocks, and processing is in a single well-defined order.
  This "single writer" design is how most low-latency trading systems are built.
- **Virtual threads** (Java 21) serve HTTP requests. Thousands of waiting requests cost almost nothing.
- **Quotes skip the queue.** They arrive about 200 times a second and only overwrite the latest value in a
  concurrent map, which the core thread reads.
- **MongoDB is off the critical path.** Writes are queued to their own thread, so a slow database never
  delays an order.

### Matching engine: one thread, no I/O inside

`EngineMain` polls Kafka and calls `MatchingEngine` on the same thread. `MatchingEngine` itself has no
Kafka, database or clock dependencies beyond timestamps, which keeps it fast and easy to unit test.

### Latency

Measured on an Apple Silicon Mac with everything local, at about 20 orders a second:

| Step | Time |
|---|---|
| OMS → engine (through Redpanda) | ~2 ms average, ~4 ms max |
| Matching one order | microseconds |

Almost all the time is spent in Kafka: the producer waits up to 1 ms to batch (`linger.ms=1`) and the
consumer waits up to 5 ms for data (`fetch.max.wait.ms=5`). For lower latency, replace Kafka on the hot
path with an in-process ring buffer or shared-memory transport (Aeron, Chronicle), and keep Kafka for
downstream consumers.

## 10. Data model

```mermaid
classDiagram
    class Quote {
        String symbol
        double bid
        double ask
        long bidSize
        long askSize
        double last
        long seq
        long tsNanos
    }
    class ExchangeCommand {
        CommandType type
        String orderId
        String account
        String symbol
        Side side
        OrderType orderType
        TimeInForce tif
        long qty
        double limitPrice
        long tsNanos
    }
    class ExchangeReport {
        ReportType type
        String orderId
        String execId
        String account
        String symbol
        Side side
        long lastQty
        double lastPx
        long leavesQty
        Liquidity liquidity
        String contraOrderId
        String reason
        long tsNanos
    }
    class OrderEvent {
        String orderId
        String clientOrderId
        String account
        String symbol
        Side side
        OrderType orderType
        TimeInForce tif
        long qty
        double limitPrice
        OrderStatus status
        long filledQty
        long leavesQty
        double avgPx
        String reason
        int version
        long createdNanos
        long updatedNanos
    }
    class Execution {
        String execId
        String orderId
        String account
        String symbol
        Side side
        long qty
        double price
        Liquidity liquidity
        long tsNanos
    }
    class Security {
        String symbol
        String name
        String sector
        double tickSize
        int lotSize
        double refPrice
        double volatility
    }
    class Account {
        String accountId
        String name
        double startingCash
        long maxOrderQty
        double maxOrderNotional
        long maxPositionQty
    }
    ExchangeCommand ..> ExchangeReport : engine answers with
    ExchangeReport ..> OrderEvent : OMS publishes
    ExchangeReport ..> Execution : FILL becomes
    OrderEvent --> Account : account
    OrderEvent --> Security : symbol
```

| Enum | Values |
|---|---|
| `Side` | `BUY`, `SELL` |
| `OrderType` | `MARKET`, `LIMIT` |
| `TimeInForce` | `DAY` (rests until cancelled), `IOC` (fill what you can now, cancel the rest) |
| `OrderStatus` | `PENDING_NEW`, `NEW`, `PARTIALLY_FILLED`, `FILLED`, `PENDING_CANCEL`, `CANCELLED`, `REJECTED` |
| `CommandType` | `NEW`, `CANCEL` |
| `ReportType` | `ACK`, `FILL`, `CANCELLED`, `REJECTED`, `CANCEL_REJECTED` |
| `Liquidity` | `BOOK` (against another client order), `STREET` (against simulated market) |

**Identifiers.** Order ids look like `O7759-42` and execution ids like `X7759-17`. The middle part comes
from the time the service started, so ids never repeat across restarts. Times are nanoseconds since the
Unix epoch (Deephaven's native time format).

## 11. Storage

MongoDB database `lucknow`:

| Collection | Written by | Contents | `_id` |
|---|---|---|---|
| `securities` | first service to start (seed) | Securities master | symbol |
| `accounts` | first service to start (seed) | Accounts and limits | account id |
| `orders` | OMS | Latest snapshot of each order (upserted on every change) | order id |
| `executions` | OMS | One document per fill (insert only) | execution id |

Seeding only inserts records that are missing, so edits made in MongoDB are kept; restart the services
to pick them up.

Redpanda keeps every topic's full history (until its retention limit), which makes it the complete
event log. MongoDB is a convenient queryable copy.

## 12. Deployment

```mermaid
flowchart TB
    subgraph mac["Mac (Apple Silicon)"]
        subgraph jvms["Host JVMs (server/scripts/start.sh, logs in server/logs/)"]
            j1["matching-engine.jar"]
            j2["oms.jar :8090"]
            j3["marketdata-sim.jar"]
            j4["bots.jar"]
        end
        browser["Browser"]
        subgraph vm["Colima VM 'deephaven' (arm64)"]
            rp["redpanda<br/>:19092 Kafka · :18081 schema registry<br/>:18082 HTTP proxy · :19644 admin"]
            rc["redpanda-console :8080"]
            mg["mongodb :27017"]
            dh["deephaven :10000<br/>mounts lucknow/server/deephaven/app.d"]
        end
    end
    j1 & j2 & j3 -- "localhost:19092" --> rp
    j2 & j3 -- "localhost:27017" --> mg
    j4 -- "localhost:8090" --> j2
    dh -- "redpanda:9092<br/>(Docker network)" --> rp
    rc -- "redpanda:9092" --> rp
    browser --> dh & rc & j2
```

- The containers are defined in `~/docker/deephaven-stack/docker-compose.yml`. All ports are bound to
  `127.0.0.1`, so nothing is reachable from other machines.
- Redpanda has **two listeners**: `localhost:19092` for programs on the Mac, and `redpanda:9092` for
  containers on the Docker network (Deephaven, Console). A Kafka client must use the address that matches
  where it runs.
- The Java services run on the Mac, not in containers, which keeps the edit-build-run loop fast.

## 13. Design decisions and limits

| Decision | Why | Trade-off |
|---|---|---|
| Kafka between every service | Decoupled services; every event is recorded and can be replayed; Deephaven and Console can watch everything | A few milliseconds per hop |
| One partition per topic | Total ordering, simple consumers | No parallelism within a topic; partition by symbol to scale |
| State in memory, consumers start at the end of each topic | Fast and simple; a restarted engine can never re-execute old orders | Restarting the OMS or engine loses open orders and positions |
| Single-writer thread in OMS and engine | No locks; deterministic; fast | One core per service; scale by sharding symbols or accounts |
| Street liquidity from the quote | A lone user can trade; prices stay realistic | Not a real market: the street never runs out for long, and fills don't move prices |
| JSON messages | Readable in Console, `rpk` and Deephaven | Larger and slower than Avro, Protobuf or SBE |
| Anonymous Deephaven, no API auth | Local demo | Must add authentication before sharing |

**Not built yet** (natural next steps): order amend; rebuilding OMS state from the event log on restart;
a WebSocket feed for UIs; user authentication; algorithmic orders (TWAP/VWAP); stop orders; end-of-day
and settlement; partitioned topics with one engine per group of symbols.
