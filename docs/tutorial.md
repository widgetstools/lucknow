# Tutorial: running and understanding the Lucknow trading backend

This tutorial takes you from an empty machine to a running trading system, then walks through placing
orders, watching every event they cause, and reading the code that handles them. By the end you will know
how each part works and where to change it.

**Where to run commands.** All backend code lives in the [`server/`](../server) folder, and backend
commands (`mvn`, `scripts/...`, `logs/...`, `java -jar ...`) run from there. Paths such as
`oms/.../OmsMain.java` are relative to `server/` too. `curl`, `docker` and `colima` commands work from
anywhere.

It assumes you can use a terminal and read Java. No trading background is needed: terms are explained as
they come up, and there is a [glossary](#glossary) at the end. For diagrams and design reasoning, read
[architecture.md](architecture.md) alongside this.

**Contents**

- [Part 1. Prerequisites](#part-1-prerequisites)
- [Part 2. Start the infrastructure](#part-2-start-the-infrastructure)
- [Part 3. Build and test](#part-3-build-and-test)
- [Part 4. Start the services](#part-4-start-the-services)
- [Part 5. Your first trades](#part-5-your-first-trades)
- [Part 6. Watch the events in Redpanda](#part-6-watch-the-events-in-redpanda)
- [Part 7. Live views in Deephaven](#part-7-live-views-in-deephaven)
- [Part 8. Records in MongoDB](#part-8-records-in-mongodb)
- [Part 9. Turn on the bots](#part-9-turn-on-the-bots)
- [Part 10. Code walkthrough: following one order](#part-10-code-walkthrough-following-one-order)
- [Part 11. Extending the system](#part-11-extending-the-system)
- [Part 12. Stopping and resetting](#part-12-stopping-and-resetting)
- [Reference: configuration](#reference-configuration)
- [Reference: troubleshooting](#reference-troubleshooting)
- [Appendix: the Docker Compose file](#appendix-the-docker-compose-file)
- [Glossary](#glossary)

---

## Part 1. Prerequisites

| Tool | Version | Used for |
|---|---|---|
| macOS on Apple Silicon | any recent | The steps were written on an M-series Mac. Linux works with small changes |
| Java (JDK) | 21 | Running the services (they use virtual threads and records) |
| Maven | 3.9+ | Building |
| Colima + Docker CLI + Compose | recent | Running Redpanda, MongoDB and Deephaven in containers |
| `curl`, `jq` | any | Calling the API. Both ship with macOS |

Install what is missing with Homebrew:

```bash
brew install --cask temurin@21
```

```bash
brew install maven colima docker docker-compose
```

Check:

```bash
java -version && mvn -version && docker compose version
```

`java -version` must say 21. If you have several JDKs, select 21 for the current shell:

```bash
export JAVA_HOME=$(/usr/libexec/java_home -v 21)
```

## Part 2. Start the infrastructure

Three pieces of infrastructure run in Docker:

- **Redpanda**: a Kafka-compatible message broker. Every service publishes and reads its messages here.
- **MongoDB**: stores reference data (stocks, accounts) and a record of orders and fills.
- **Deephaven**: a real-time analytics engine. It reads the message streams and shows live tables.

Plus **Redpanda Console**, a web UI for browsing topics and messages.

### 2.1 Start a Docker VM

On a Mac, Docker containers run inside a Linux virtual machine. Colima manages that VM. Create one that
runs natively on Apple Silicon (arm64) with enough memory for Deephaven:

```bash
colima start deephaven --arch aarch64 --vm-type vz --vz-rosetta --cpu 6 --memory 12 --disk 60
```

This creates a Colima *profile* named `deephaven` and points the `docker` command at it. After the first
time, `colima start deephaven` is enough.

> If you already have an x86_64 Colima VM, don't run this stack in it. Everything in it is emulated, so
> Deephaven and Redpanda are very slow there, and Redpanda may not start at all.

### 2.2 Start the containers

The stack is defined in a Docker Compose file. On the machine this was built on it lives in
`~/docker/deephaven-stack/docker-compose.yml`. If you don't have it, copy it from the
[appendix](#appendix-the-docker-compose-file) and change the `app.d` path to where you cloned this repo.

```bash
cd ~/docker/deephaven-stack && docker compose up -d
```

Wait until everything is healthy:

```bash
docker compose -f ~/docker/deephaven-stack/docker-compose.yml ps
```

You should see `deephaven`, `redpanda` and `mongodb` with `(healthy)`, and `redpanda-console` up.

### 2.3 Check each piece

| Check | Command or URL | Expected |
|---|---|---|
| Redpanda | `docker exec redpanda rpk cluster health` | `Healthy: true` |
| MongoDB | `docker exec mongodb mongosh --quiet --eval 'db.version()'` | A version such as `8.x` |
| Deephaven | http://localhost:10000/ide/ | The Deephaven IDE |
| Redpanda Console | http://localhost:8080 | The Console overview |

**Two addresses for Redpanda.** Programs on your Mac connect to `localhost:19092`. Containers on the Docker
network (Deephaven, Console) connect to `redpanda:9092`. Kafka clients are told which address to use when
they connect, so each must use the one that matches where it runs. This is the most common cause of
"cannot connect" errors with Kafka in Docker.

## Part 3. Build and test

Go to the backend folder (the rest of the tutorial assumes you are there):

```bash
cd server
```

```bash
mvn -q package
```

This compiles the five modules, runs the unit tests and builds one self-contained ("fat") jar per
service (paths relative to `server/`):

| Jar | Service |
|---|---|
| `matching-engine/target/matching-engine.jar` | Matching engine |
| `oms/target/oms.jar` | OMS (REST API) |
| `marketdata-sim/target/marketdata-sim.jar` | Market data simulator |
| `bots/target/bots.jar` | Demo order bots |

To run only the tests and see the results:

```bash
mvn test
```

Look for `Tests run: 9, Failures: 0` (matching engine) and `Tests run: 5, Failures: 0` (OMS). The tests are
a good first read: `MatchingEngineTest` shows each matching rule in a few lines, and `OrderManagerTest`
shows the risk checks and order lifecycle.

## Part 4. Start the services

Start everything except the bots, so the market is quiet while you learn:

```bash
scripts/start.sh --no-bots
```

The script starts the services in this order, each as a background Java process:

1. **Matching engine**. It must be listening before any orders arrive.
2. **OMS**. The script waits until `GET /api/health` answers.
3. **Market data simulator**.

Each writes a log to `logs/<service>.log` and its process id to `logs/<service>.pid`.

### 4.1 What happens at startup

- The first service to connect to MongoDB **seeds the reference data**: 20 stocks into
  `lucknow.securities` and 4 accounts into `lucknow.accounts`. Existing records are left alone.
- Each service **creates any missing Kafka topics** (one partition each).
- The OMS and the engine **start reading each topic at its current end**. They keep their state in memory,
  so they must not replay old commands: a replayed `NEW` would trade again.

### 4.2 Read the logs

```bash
tail -n 3 logs/*.log
```

Expected lines:

```
OmsMain - OMS listening on http://localhost:8090/api (20 securities, 4 accounts)
MarketDataSimulator - Publishing 20 symbols every 100 ms to md.quotes (time scale 300.0x)
EngineMain - Matching engine running: exchange.commands + md.quotes -> exchange.reports
```

Every 10 seconds the engine logs a summary:

```
EngineMain - last 10s: 0 commands, 2000 quotes, 0 fills, 0 resting | OMS->engine latency avg 0 us, max 0 us
```

2,000 quotes in 10 seconds is 20 stocks × 10 ticks a second: the market data is flowing.

### 4.3 Check the OMS

```bash
curl -s localhost:8090/api/health | jq
```

```json
{
  "status": "UP",
  "killSwitch": false,
  "openOrders": 0,
  "symbolsWithQuotes": 20
}
```

`symbolsWithQuotes: 20` means the OMS is receiving prices for every stock.

## Part 5. Your first trades

All examples use `curl` and `jq`. Set a shortcut for the API address:

```bash
export API=http://localhost:8090/api
```

### 5.1 Look at the market

```bash
curl -s $API/quotes | jq -r '.[] | "\(.symbol)\t\(.bid)\t\(.ask)\t\(.bidSize)x\(.askSize)"'
```

```
AAPL    231.87  231.96  1200x500
AMD     137.11  137.16  300x1900
...
```

- **Bid**: the highest price someone will pay. If you sell now, you get about this.
- **Ask**: the lowest price someone will sell at. If you buy now, you pay about this.
- **Sizes**: how many shares are available at those prices.

Run it again: prices move every 100 ms. Save the current AAPL mid price (halfway between bid and ask)
for the next steps:

```bash
MID=$(curl -s $API/quotes | jq '.[] | select(.symbol=="AAPL") | ((.bid+.ask)/2*100|round/100)'); echo $MID
```

And look at the accounts you can trade with:

```bash
curl -s $API/accounts | jq -r '.[] | "\(.accountId)\tcash \(.cash)\tbuying power \(.buyingPower)"'
```

### 5.2 Place a limit order that waits

A **limit order** says "buy (or sell) at this price or better". Bid 1% below the market, so it can't fill
yet:

```bash
PX=$(echo "$MID * 0.99" | bc -l | xargs printf "%.2f"); echo $PX
```

```bash
curl -s -XPOST $API/orders -d "{\"account\":\"ACC-ALPHA\",\"symbol\":\"AAPL\",\"side\":\"BUY\",\"qty\":100,\"limitPrice\":$PX}" | tee /tmp/order.json | jq
```

```json
{
  "orderId": "O7759-1",
  "account": "ACC-ALPHA",
  "symbol": "AAPL",
  "side": "BUY",
  "orderType": "LIMIT",
  "tif": "DAY",
  "qty": 100,
  "limitPrice": 229.6,
  "status": "PENDING_NEW",
  "filledQty": 0,
  "leavesQty": 100,
  "avgPx": 0.0,
  "reason": null,
  "version": 1,
  ...
}
```

What happened:

1. The OMS ran the [risk checks](architecture.md#6-pre-trade-risk-checks) and they passed.
2. It reserved 100 × 229.60 = 22,960 of ACC-ALPHA's buying power.
3. It sent a `NEW` command to the matching engine and answered `201 Created` with status `PENDING_NEW`
   ("sent, not yet confirmed").

`orderType` defaulted to `LIMIT` because you gave a price. `tif` (time in force) defaulted to `DAY`: the
order stays on the book until it fills or you cancel it.

Ask for the order again:

```bash
ID=$(jq -r .orderId /tmp/order.json); curl -s $API/orders/$ID | jq '{orderId, status, leavesQty, version}'
```

```json
{ "orderId": "O7759-1", "status": "NEW", "leavesQty": 100, "version": 2 }
```

The engine acknowledged it (`ACK`), so it is now `NEW`: resting on AAPL's order book. `version` went from
1 to 2 because the order changed once. Check that the buying power is reserved:

```bash
curl -s $API/accounts | jq '.[] | select(.accountId=="ACC-ALPHA") | {cash, openBuyNotional, buyingPower}'
```

### 5.3 Cancel it

```bash
curl -s -XDELETE $API/orders/$ID | jq '{status}'
```

```json
{ "status": "PENDING_CANCEL" }
```

The OMS can't cancel on its own authority: the order lives on the exchange. It marks the order
`PENDING_CANCEL` and asks the engine. A moment later:

```bash
curl -s $API/orders/$ID | jq '{status, reason}'
```

```json
{ "status": "CANCELLED", "reason": "Cancelled on request" }
```

The reservation is released and buying power is back to the full cash amount.

### 5.4 Buy at the market

A **market order** has no price: "buy now at whatever the market charges". Leave out `limitPrice`:

```bash
curl -s -XPOST $API/orders -d '{"account":"ACC-ALPHA","symbol":"AAPL","side":"BUY","qty":200}' | jq -r .orderId > /tmp/id
```

```bash
curl -s $API/orders/$(cat /tmp/id) | jq '{orderType, tif, status, filledQty, avgPx}'
```

```json
{ "orderType": "MARKET", "tif": "IOC", "status": "FILLED", "filledQty": 200, "avgPx": 232.14 }
```

It filled at about the ask. Market orders are always **IOC** (immediate or cancel): if not enough shares
were available, the rest would be cancelled rather than left on the book. With no other client selling,
the shares came from the **street**: the simulated rest of the market, represented by the quote.

You now own AAPL:

```bash
curl -s "$API/positions?account=ACC-ALPHA" | jq
```

```json
[ { "account": "ACC-ALPHA", "symbol": "AAPL", "qty": 200, "mark": 232.485, "marketValue": 46497.0 } ]
```

`mark` is the current mid price. Watch your P&L move with the market:

```bash
for i in 1 2 3 4 5; do curl -s $API/accounts | jq -r '.[] | select(.accountId=="ACC-ALPHA") | "pnl \(.pnl)"'; sleep 1; done
```

### 5.5 Sell to close

```bash
curl -s -XPOST $API/orders -d '{"account":"ACC-ALPHA","symbol":"AAPL","side":"SELL","qty":200}' | jq '{orderId, status}'
```

After this the AAPL position is flat (zero) and the account's P&L is fixed (realized). Since you bought at
the ask and sold at the bid, you probably lost about the spread, plus or minus how far the price moved.

### 5.6 Trade with another client

So far every fill came from the street. Orders from different accounts can also trade with **each other**
on the book. Rest a sell from ACC-BETA at the mid (inside the spread, better than the street ask), then
buy it from ACC-GAMMA at the same price:

```bash
MID=$(curl -s $API/quotes | jq '.[] | select(.symbol=="MSFT") | ((.bid+.ask)/2*100|round/100)')
```

```bash
curl -s -XPOST $API/orders -d "{\"account\":\"ACC-BETA\",\"symbol\":\"MSFT\",\"side\":\"SELL\",\"qty\":300,\"limitPrice\":$MID}" | jq -r .orderId > /tmp/sell
```

```bash
curl -s -XPOST $API/orders -d "{\"account\":\"ACC-GAMMA\",\"symbol\":\"MSFT\",\"side\":\"BUY\",\"qty\":300,\"limitPrice\":$MID}" | jq -r .orderId > /tmp/buy
```

Then see how each order filled (the `liquidity` field is in the executions; Part 6 shows how to read
them):

```bash
curl -s $API/orders/$(cat /tmp/sell) | jq '{status, avgPx}'; curl -s $API/orders/$(cat /tmp/buy) | jq '{status, avgPx}'
```

Usually both are `FILLED` at the same price: a **book** trade. Sometimes the market moves between your
two commands. If the bid rises to the sell price first, the sell fills against the street and the buy
rests instead. That is realistic: a resting order can be filled by anyone. Run the three commands quickly
together to make a book trade more likely.

**Self-trade prevention.** Try the same with *one* account on both sides. The second order does not trade
with the first: an account trading with itself is a "wash trade", which exchanges forbid. The engine
cancels the resting order (reason `Self-trade prevention: cancelled resting order`) and the new one rests.

### 5.7 Get rejected

Every check in the OMS has a reason. Try each of these; they return HTTP `422`:

```bash
curl -s -XPOST $API/orders -d '{"account":"ACC-ALPHA","symbol":"AAPL","side":"BUY","qty":100,"limitPrice":999.00}' | jq -r .reason
```

```
limitPrice 999.00 is more than 10% away from the market (232.39)
```

That is a **fat-finger check**: it catches typos such as an extra digit.

```bash
curl -s -XPOST $API/orders -d '{"account":"ACC-GAMMA","symbol":"NFLX","side":"BUY","qty":5000}' | jq -r .reason
```

```
Order value 4557207 exceeds the account's max order value 500000
```

```bash
curl -s -XPOST $API/orders -d '{"account":"ACC-ALPHA","symbol":"AAPL","side":"BUY","qty":100,"limitPrice":231.005}' | jq -r .reason
```

```
limitPrice 231.005 is not a multiple of the tick size 0.01
```

```bash
curl -s -XPOST $API/orders -d '{"account":"ACC-ALPHA","symbol":"ZZZZ","side":"BUY","qty":1}' | jq -r .reason
```

```
Unknown symbol ZZZZ
```

A malformed request (for example `"side":"BUZ"`) gets HTTP `400` with the parsing error instead, and no
order is created.

Rejected orders are still recorded with status `REJECTED`, so you have an audit trail of what was refused
and why.

### 5.8 The kill switch

A **kill switch** stops all trading at once, for example when an algorithm misbehaves. First leave an
order resting:

```bash
curl -s -XPOST $API/orders -d "{\"account\":\"ACC-ALPHA\",\"symbol\":\"AAPL\",\"side\":\"BUY\",\"qty\":100,\"limitPrice\":$PX}" | jq -r .orderId > /tmp/id
```

Turn the switch on:

```bash
curl -s -XPOST $API/admin/kill-switch -d '{"enabled":true}'
```

```json
{"cancelRequests":1,"enabled":true}
```

The open order is cancelled, and any new order is rejected:

```bash
curl -s -XPOST $API/orders -d '{"account":"ACC-ALPHA","symbol":"AAPL","side":"BUY","qty":1}' | jq -r .reason
```

```
Kill switch is on: all new orders are blocked
```

Turn it off again:

```bash
curl -s -XPOST $API/admin/kill-switch -d '{"enabled":false}'
```

### 5.9 API summary

| Method | Path | Notes |
|---|---|---|
| `POST` | `/api/orders` | Body: `account`, `symbol`, `side`, `qty`, optional `limitPrice`, `type`, `tif`, `clientOrderId`. 201 or 422 |
| `DELETE` | `/api/orders/{id}` | 202, then the order becomes `CANCELLED` (or stays `FILLED` if it filled first) |
| `GET` | `/api/orders/{id}` | One order |
| `GET` | `/api/orders` | Query: `account`, `open=true`, `limit` (default 200). Newest first |
| `GET` | `/api/positions` | Query: `account` |
| `GET` | `/api/accounts` | Cash, reserved, buying power, market value, equity, P&L, limits |
| `GET` | `/api/quotes` | Latest quote per symbol |
| `GET` | `/api/securities` | Securities master |
| `POST` | `/api/admin/kill-switch` | Body `{"enabled": true}` or `false` |
| `GET` | `/api/health` | Status |

## Part 6. Watch the events in Redpanda

Every step in Part 5 produced Kafka messages. Seeing them is the best way to understand the flow.

### 6.1 The topics

```bash
docker exec redpanda rpk topic list
```

| Topic | Carries |
|---|---|
| `md.quotes` | Prices from the simulator |
| `exchange.commands` | `NEW` and `CANCEL` from the OMS to the engine |
| `exchange.reports` | `ACK`, `FILL`, `CANCELLED`, `REJECTED`, `CANCEL_REJECTED` from the engine |
| `orders.events` | Order snapshots from the OMS |
| `executions` | Fills from the OMS |

### 6.2 Watch messages live

Open a second terminal and follow the commands going to the exchange:

```bash
docker exec -it redpanda rpk topic consume exchange.commands -o end -f '%v\n'
```

And in a third, the reports coming back:

```bash
docker exec -it redpanda rpk topic consume exchange.reports -o end -f '%v\n'
```

Now place a market order in the first terminal (as in 5.4) and watch: one `NEW` command, then an `ACK`,
one or more `FILL`s, and possibly a `CANCELLED` for any part the market could not fill. Stop each
consumer with Ctrl+C.

### 6.3 Follow one order through every topic

Place an order and keep its id:

```bash
ID=$(curl -s -XPOST $API/orders -d '{"account":"ACC-BETA","symbol":"NVDA","side":"BUY","qty":300}' | jq -r .orderId); echo $ID
```

Then search the last few hundred messages of each topic for it:

```bash
for t in exchange.commands exchange.reports orders.events executions; do echo "== $t"; docker exec redpanda rpk topic consume $t -o -300 -n 300 -f '%v\n' | grep "\"$ID\"" | jq -c '{type, status, lastQty, lastPx, qty, price, leavesQty, version} | with_entries(select(.value != null))'; done
```

You will see something like:

```
== exchange.commands
{"type":"NEW","qty":300}
== exchange.reports
{"type":"ACK","lastQty":0,"lastPx":0.0,"leavesQty":300}
{"type":"FILL","lastQty":300,"lastPx":125.67,"leavesQty":0}
== orders.events
{"status":"PENDING_NEW","qty":300,"leavesQty":300,"version":1}
{"status":"NEW","qty":300,"leavesQty":300,"version":2}
{"status":"FILLED","qty":300,"leavesQty":0,"version":3}
== executions
{"qty":300,"price":125.67}
```

That is the whole life of an order: one command in, three reports out, three order snapshots and one
execution published. Compare it with the sequence diagram in
[architecture.md](architecture.md#4-life-of-an-order).

### 6.4 In the browser

Open Redpanda Console at http://localhost:8080 → **Topics** → `orders.events` → **Messages**. You can
filter, search by key (the symbol) and inspect each JSON message.

## Part 7. Live views in Deephaven

Deephaven reads the same topics and keeps tables up to date as messages arrive: no refresh, no polling.
The tables are defined in [`server/deephaven/app.d/trading.py`](../server/deephaven/app.d/trading.py), which Deephaven
runs at startup.

### 7.1 Open the tables

1. Open http://localhost:10000/ide/.
2. Click **Panels** (top right) and choose `orders`. The order blotter opens and updates live.
3. Open `positions`, `pnl_by_account` and `fills` the same way. Drag tabs to arrange them side by side.

| Table | What to look at |
|---|---|
| `orders` | Every order, newest first, with status, fills and reason |
| `open_orders` | Orders still working |
| `fills` | Each fill, with `Liquidity` `BOOK` or `STREET` |
| `positions` | Net quantity, cash flow, live `Mark` and `PnL` per account and symbol |
| `pnl_by_account` | One row per account |
| `quotes` | Latest price per stock, with spread in basis points |
| `rejected_orders` | What risk refused, and why |
| `order_status_counts` | How many orders are in each state |
| `symbol_activity` | Filled quantity and VWAP per stock |

Place a few orders with `curl` and watch them appear. In `positions`, `Mark` and `PnL` change every
100 ms as prices move, even when you aren't trading.

### 7.2 Query in the console

The console at the top of the IDE runs Python against the same live tables. Try these one at a time.
Each result is itself a live table that opens in a new panel.

Only ACC-ALPHA's orders:

```python
alpha_orders = orders.where("Account == `ACC-ALPHA`")
```

Fills in the last minute (`'PT1m'` is a one-minute duration):

```python
recent_fills = fills.where("Timestamp > now() - 'PT1m'")
```

Average fill size by account and side:

```python
from deephaven import agg
fill_sizes = fills.agg_by([agg.avg("AvgQty = Qty"), agg.count_("Fills")], by=["Account", "Side"])
```

A live price chart for AAPL:

```python
from deephaven.plot.figure import Figure
aapl_chart = Figure().plot_xy(series_name="AAPL mid", t=quote_history.where("Symbol == `AAPL`"), x="Timestamp", y="Mid").show()
```

Strings in Deephaven formulas use backticks (`` `ACC-ALPHA` ``), because the whole formula is already a
Python string.

### 7.3 How the views are built

Open `server/deephaven/app.d/trading.py`. The pattern is the same for each topic:

```python
executions = _with_time(
    _consume(
        "executions",
        {"execId": ("ExecId", dht.string), ..., "price": ("Price", dht.double), ...},
        kc.TableType.append(),
        kc.ALL_PARTITIONS_SEEK_TO_BEGINNING,
    )
)
```

- `_consume` maps each JSON field to a typed column and subscribes to the topic.
- **Table types.** `append` keeps every row (used for orders and fills). `blink` keeps only the rows from
  the latest update cycle, used for quotes, where only `last_by("Symbol")` matters. `ring(n)` keeps the last
  `n` rows, used for the price history.
- **Offsets.** Orders and executions are read from the **start** of the topic, so the blotter is complete.
  Quotes are read from the **end**, since old prices don't matter.

Positions are a few lines of table operations, and they stay live automatically:

```python
positions = (
    executions.update_view(["SignedQty = Side == `BUY` ? Qty : -Qty",
                            "CashFlow = -SignedQty * Price", "Notional = Qty * Price"])
    .agg_by([agg.sum_(["NetQty = SignedQty", "CashFlow", "TradedNotional = Notional"]),
             agg.count_("Fills")], by=["Account", "Symbol"])
    .natural_join(quotes, on="Symbol", joins="Mark = Mid")
    .update_view(["MarketValue = NetQty * Mark", "PnL = CashFlow + MarketValue"])
)
```

Every new fill updates one row of the aggregation; every new quote updates `Mark` and `PnL` for that
symbol's rows. Deephaven works out the minimum recalculation by itself.

Note: Deephaven reads the topics from the beginning, so after you restart the OMS (which starts with
empty positions) Deephaven still shows positions from earlier runs.

## Part 8. Records in MongoDB

Open a Mongo shell on the `lucknow` database:

```bash
docker exec -it mongodb mongosh lucknow
```

Then, inside the shell:

```javascript
db.securities.find({}, {name: 1, refPrice: 1}).limit(5)
db.accounts.find()
db.orders.countDocuments()
db.orders.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }])
db.orders.find({ status: "REJECTED" }, { symbol: 1, account: 1, reason: 1 }).sort({ createdNanos: -1 }).limit(5)
db.executions.aggregate([{ $group: { _id: "$liquidity", fills: { $sum: 1 }, shares: { $sum: "$qty" } } }])
```

`orders` holds the **latest** state of each order (one document, overwritten on every change).
`executions` holds every fill. Leave the shell with `exit`.

### Change a limit

Reference data is read at startup, so you can change it in MongoDB and restart the OMS. For example, give
ACC-GAMMA a bigger maximum order value:

```bash
docker exec mongodb mongosh --quiet lucknow --eval 'db.accounts.updateOne({_id: "ACC-GAMMA"}, {$set: {maxOrderNotional: 1000000}})'
```

```bash
scripts/stop.sh && scripts/start.sh --no-bots
```

The NFLX order rejected in 5.7 now passes the value check.

## Part 9. Turn on the bots

The bots send a steady mix of orders through the same REST API you used, so the blotters and P&L move
on their own. Start them:

```bash
scripts/start.sh
```

(Services already running are left alone; only the bots start.) Every 10 seconds they log what happened:

```bash
tail -f logs/bots.log
```

```
BotsMain - last 10s: 197 accepted, 3 rejected by risk, 51 cancel requests, 0 errors
```

And the engine shows the load:

```bash
grep "last 10s" logs/matching-engine.log | tail -3
```

```
last 10s: 243 commands, 2000 quotes, 146 fills, 45 resting | OMS->engine latency avg 2135 us, max 4357 us
```

- **commands**: new orders and cancels that reached the engine.
- **fills**: fill reports sent (a book trade counts twice, one per side).
- **resting**: orders currently on all the books.
- **latency**: time from the OMS creating a command to the engine starting to process it, including the
  trip through Redpanda.

Watch `order_status_counts` and `pnl_by_account` in Deephaven now.

### Push harder

Stop the bots and restart them at 200 orders a second:

```bash
kill $(cat logs/bots.pid) && rm logs/bots.pid
```

```bash
BOT_RATE=200 nohup java -jar bots/target/bots.jar > logs/bots.log 2>&1 & echo $! > logs/bots.pid
```

Then watch the engine log. Matching takes microseconds per order; nearly all of the latency is Kafka
batching and polling, which is a deliberate trade-off (see
[architecture.md §9](architecture.md#9-threading-and-performance)).

## Part 10. Code walkthrough: following one order

This part follows a single `POST /api/orders` through the code, in the order it executes. Open each file
as you go.

### Step 1: the HTTP handler. `oms/.../OmsMain.java`

```java
app.post("/api/orders", ctx -> {
    NewOrderRequest req = Json.read(ctx.body(), NewOrderRequest.class);   // 400 if malformed
    OrderEvent e = onCore(() -> oms.submit(req));
    ctx.status(e.status() == OrderStatus.REJECTED ? 422 : 201).json(e);
});
```

The request runs on a **virtual thread**, but it doesn't touch any state. `onCore` hands the work to the
single `oms-core` thread and waits for the answer:

```java
private <T> T onCore(Callable<T> work) throws Exception {
    return core.submit(work).get(5, TimeUnit.SECONDS);
}
```

Because only `oms-core` ever reads or changes orders, cash and positions, `OrderManager` needs no locks.
Many requests can wait at once; they are processed one by one, in arrival order.

`NewOrderRequest` is a Java record. Its helpers fill in defaults: `LIMIT` if there is a price, else
`MARKET`; `DAY` unless given; market orders always `IOC`.

### Step 2: risk. `oms/.../OrderManager.submit` and `RiskChecks.check`

```java
OrderEvent submit(NewOrderRequest r) {
    Order o = new Order(idPrefix + (++nextId), r);
    ...
    String reject = RiskChecks.check(r, securities.get(r.symbol()), pf, quote, killSwitch);
    if (reject != null) { o.reason = reject; o.touch(OrderStatus.REJECTED); out.orderEvent(o.toEvent()); ... }
    o.reservePx = RiskChecks.reservePrice(r, quote);
    pf.reserve(o);                         // hold buying power and position capacity
    openOrders.put(o.orderId, o);
    out.orderEvent(o.toEvent());           // PENDING_NEW snapshot
    out.command(new ExchangeCommand(CommandType.NEW, ...));
```

`RiskChecks.check` is a static method with no side effects: it takes the request, the security, the
account's portfolio, the latest quote and the kill switch, and returns `null` or a reason. That makes each
rule easy to test on its own (see `OrderManagerTest`).

`out` is an `Outbox`: an interface with three methods (`command`, `orderEvent`, `execution`). In
production, `OmsMain` implements it by sending to Kafka and saving to MongoDB. In tests, it adds to lists.
`OrderManager` doesn't know about Kafka at all.

### Step 3: Kafka. `common/.../Kafka.java`

```java
public static void send(KafkaProducer<String, String> producer, String topic, String key, Object value) {
    producer.send(new ProducerRecord<>(topic, key, Json.write(value)));
}
```

The value is the record serialized as JSON; the key is the symbol. The producer is set for low latency
(`linger.ms=1`, `acks=1`, lz4 compression).

On the reading side, `Kafka.tailConsumer` doesn't use a consumer group. It takes every partition of the
topics directly and jumps to the end, so a restarted service never sees messages from before it started.

### Step 4: the engine loop. `matching-engine/.../EngineMain.java`

```java
for (ConsumerRecord<String, String> rec : consumer.poll(Duration.ofMillis(20))) {
    if (Topics.MD_QUOTES.equals(rec.topic())) {
        engine.onQuote(Json.read(rec.value(), Quote.class), out);
    } else {
        engine.onCommand(Json.read(rec.value(), ExchangeCommand.class), out);
    }
}
```

One thread reads both commands and quotes and feeds them to `MatchingEngine`. `out` sends each report to
`exchange.reports`.

### Step 5: matching. `matching-engine/.../MatchingEngine.onNew`

1. Send `ACK`.
2. Loop while the order has quantity left:
   - Look at the best order on the opposite side of the book, and at the street price and size from the
     latest quote.
   - If the best book order belongs to the same account, cancel it (self-trade prevention) and loop again.
   - If neither crosses the order's limit, stop.
   - Otherwise fill against whichever price is better for the incoming order. The book wins ties. A book
     trade sends a `FILL` to **both** orders, at the resting order's price.
3. Whatever is left either rests on the book (`DAY` limit orders) or is cancelled (`MARKET`, `IOC`).

`OrderBook` keeps each side as a `TreeMap<Long, ArrayDeque<Resting>>`: price → queue of orders in arrival
order. Prices are `long` counts of 1/10,000 so comparisons are exact. A `HashMap` by order id makes
cancels fast.

`onQuote` updates the street price and size, then fills any resting orders that the new quote crosses.

Read `MatchingEngineTest` next to this code: each test is one rule.

### Step 6: back in the OMS. `OrderManager.onReport`

The `oms-kafka` thread reads `exchange.reports` and queues each report onto `oms-core`:

```java
case FILL -> {
    long q = Math.min(r.lastQty(), o.qty - o.filledQty);
    o.applyFill(q, r.lastPx());            // filled quantity and average price
    pf.release(o, q);                      // free the reserved buying power for q
    pf.book(o.side, o.symbol, q, r.lastPx());  // position and cash
    o.touch(o.filledQty == o.qty ? FILLED : PARTIALLY_FILLED);
    out.execution(new Execution(...));
    out.orderEvent(o.toEvent());
}
```

`ACK` moves `PENDING_NEW` to `NEW`. `CANCELLED` and `REJECTED` release whatever is still reserved and end
the order. `CANCEL_REJECTED` (the order had already gone) puts a `PENDING_CANCEL` order back to its
previous state.

### Step 7: storage and views

- `Store` (OMS) writes each order snapshot and execution to MongoDB on its own thread.
- Deephaven reads `orders.events` and `executions` and updates its tables.

That is the full path: **HTTP → core thread → risk → Kafka → engine → Kafka → core thread → Kafka and
MongoDB → Deephaven.**

## Part 11. Extending the system

Three small exercises that touch different layers.

### 11.1 Add a risk check: restricted list

Firms often block trading in certain stocks (for example, when they hold inside information). Add a
restricted list to `server/oms/src/main/java/com/lucknow/oms/RiskChecks.java`:

```java
static final java.util.Set<String> RESTRICTED = java.util.Set.of("TSLA");
```

and in `check`, right after the unknown-symbol check:

```java
if (RESTRICTED.contains(sec.symbol())) {
    return sec.symbol() + " is on the restricted list";
}
```

Add a test to `OrderManagerTest` (the test setup only has AAPL, so add a TSLA `Security` to its map
first), then run:

```bash
mvn -q test -pl oms -am
```

Rebuild and restart the OMS, and try a TSLA order:

```bash
mvn -q package -DskipTests && scripts/stop.sh && scripts/start.sh --no-bots
```

A better version would load the list from a MongoDB collection, so it can change without a rebuild.

### 11.2 Add a Deephaven view: fill rate by account

Add to the end of `server/deephaven/app.d/trading.py`, before the export list:

```python
fill_rate = orders.agg_by(
    [agg.count_("Orders"), agg.count_where("Filled", "Status == `FILLED`")],
    by="Account",
).update_view(["FillRatePct = 100.0 * Filled / Orders"])
```

Add `"fill_rate"` to the export list at the bottom, then restart Deephaven to reload the script:

```bash
docker restart deephaven
```

To try a query without restarting, paste it into the IDE console instead (Part 7.2).

### 11.3 Add a stock

Insert it into the securities master:

```bash
docker exec mongodb mongosh --quiet lucknow --eval 'db.securities.insertOne({_id: "ORCL", name: "Oracle", sector: "Technology", tickSize: 0.01, lotSize: 1, refPrice: 172.40, volatility: 0.30})'
```

Restart the services. The simulator now publishes ORCL quotes, the OMS accepts ORCL orders, and the
matching engine creates an ORCL book on the first order. Deephaven needs no change: its tables are keyed
by symbol.

### More ideas

| Feature | Where |
|---|---|
| Amend an order (change price or quantity) | New `REPLACE` command type; OMS `PUT /api/orders/{id}`; engine keeps queue position only if size goes down |
| WebSocket feed of order events for a UI | OMS: a Javalin `ws()` endpoint fed from `Outbox.orderEvent` |
| Survive OMS restarts | On start, read `orders.events` from the beginning and rebuild `OrderManager` state |
| Stop orders | OMS holds them and sends a `MARKET` order when the quote crosses the stop price |
| Algorithms (TWAP) | A new service that splits a parent order into child orders over time through the REST API |
| Scale out | Partition topics by symbol and run one engine per partition |

## Part 12. Stopping and resetting

Stop the Java services (from `server/`):

```bash
scripts/stop.sh
```

Stop the containers (data is kept in Docker volumes):

```bash
cd ~/docker/deephaven-stack && docker compose down
```

Stop the VM:

```bash
colima stop deephaven
```

### Start over with empty data

Delete all topics (the services recreate them on start):

```bash
docker exec redpanda rpk topic delete md.quotes exchange.commands exchange.reports orders.events executions
```

Delete the database (reference data is seeded again on start):

```bash
docker exec mongodb mongosh --quiet lucknow --eval 'db.dropDatabase()'
```

Restart Deephaven so its tables start empty:

```bash
docker restart deephaven
```

## Reference: configuration

All settings are environment variables with defaults for the local stack.

| Variable | Default | Used by | Meaning |
|---|---|---|---|
| `KAFKA_BOOTSTRAP` | `localhost:19092` | all | Kafka address |
| `MONGO_URI` | `mongodb://localhost:27017` | sim, OMS | MongoDB address |
| `MONGO_DB` | `lucknow` | sim, OMS | Database name |
| `OMS_PORT` | `8090` | OMS, `start.sh` | REST port |
| `TICK_MS` | `100` | sim | Milliseconds between quotes for each symbol |
| `TIME_SCALE` | `300` | sim | Simulated seconds per real second. Higher means faster-moving prices |
| `BOT_RATE` | `20` | bots | Orders per second |
| `OMS_URL` | `http://localhost:8090` | bots | Where to send orders |

Fixed in code (change and rebuild):

| Setting | Value | Where |
|---|---|---|
| Fat-finger price band | 10% | `RiskChecks.PRICE_BAND` |
| Market buy buffer for buying power | 2% | `RiskChecks.MARKET_BUY_BUFFER` |
| Spread | about 4 bps, at least 1 tick | `MarketDataSimulator.tick` |
| Topic partitions | 1 | `Kafka.ensureTopics` |

## Reference: troubleshooting

| Symptom | Cause and fix |
|---|---|
| `failed to connect to the docker API ... docker.sock` | The VM isn't running: `colima start deephaven` |
| `docker` talks to the wrong VM | Select the context: `docker context use colima-deephaven` |
| Service log: `Cannot reach Kafka at localhost:19092` | Redpanda is down or still starting: `docker compose ps` in the stack folder |
| `start.sh`: `OMS did not come up` | Read `logs/oms.log`. Port 8090 may be in use: `lsof -iTCP:8090 -sTCP:LISTEN` |
| `start.sh`: `Missing ...jar` | Build first: `mvn -q package -DskipTests` |
| Every market order is rejected with `No market price` | The simulator isn't running: check `logs/marketdata-sim.log` and `/api/health` |
| Orders stay `PENDING_NEW` forever | The engine isn't running, or was started after the OMS sent the order. Check `logs/matching-engine.log` |
| `UnsupportedClassVersionError` | Running with Java older than 21: set `JAVA_HOME` (Part 1) |
| Deephaven has no `orders` panel | The `app.d` folder isn't mounted, or the script failed: `docker logs deephaven 2>&1 \| grep -iE "error\|exports"` |
| Deephaven shows positions the OMS doesn't | Expected after an OMS restart: Deephaven reads the whole topic history, the OMS starts empty |
| Logs say `SLF4J: Defaulting to no-operation (NOP) logger` | An old `slf4j-api` got onto the classpath; the parent `pom.xml` pins version 2. Rebuild |

## Appendix: the Docker Compose file

Save as `docker-compose.yml` in any folder and change `/path/to/lucknow` to your clone of this repo.

```yaml
name: deephaven-stack

services:
  deephaven:
    image: ghcr.io/deephaven/server:latest
    container_name: deephaven
    ports:
      - "127.0.0.1:10000:10000"
    volumes:
      - ./data:/data
      # Lucknow trading views, loaded at startup (Deephaven application mode).
      - /path/to/lucknow/server/deephaven/app.d:/app.d:ro
    environment:
      # Local dev only: no login. Ports are bound to 127.0.0.1.
      START_OPTS: -Xmx4g -DAuthHandlers=io.deephaven.auth.AnonymousAuthenticationHandler -Ddeephaven.application.dir=/app.d
    depends_on:
      redpanda:
        condition: service_healthy
    restart: unless-stopped

  redpanda:
    image: docker.redpanda.com/redpandadata/redpanda:latest
    container_name: redpanda
    command:
      - redpanda
      - start
      - --mode=dev-container
      - --smp=1
      - --memory=1G
      - --kafka-addr=internal://0.0.0.0:9092,external://0.0.0.0:19092
      - --advertise-kafka-addr=internal://redpanda:9092,external://localhost:19092
      - --schema-registry-addr=internal://0.0.0.0:8081,external://0.0.0.0:18081
      - --pandaproxy-addr=internal://0.0.0.0:8082,external://0.0.0.0:18082
      - --advertise-pandaproxy-addr=internal://redpanda:8082,external://localhost:18082
    ports:
      - "127.0.0.1:19092:19092"   # Kafka API (from host)
      - "127.0.0.1:18081:18081"   # Schema Registry
      - "127.0.0.1:18082:18082"   # HTTP Proxy
      - "127.0.0.1:19644:9644"    # Admin API
    volumes:
      - redpanda-data:/var/lib/redpanda/data
    healthcheck:
      test: ["CMD-SHELL", "rpk cluster health | grep -E 'Healthy:.+true' || exit 1"]
      interval: 5s
      timeout: 5s
      retries: 30
    restart: unless-stopped

  redpanda-console:
    image: docker.redpanda.com/redpandadata/console:latest
    container_name: redpanda-console
    environment:
      KAFKA_BROKERS: redpanda:9092
      KAFKA_SCHEMAREGISTRY_ENABLED: "true"
      KAFKA_SCHEMAREGISTRY_URLS: http://redpanda:8081
      REDPANDA_ADMINAPI_ENABLED: "true"
      REDPANDA_ADMINAPI_URLS: http://redpanda:9644
    ports:
      - "127.0.0.1:8080:8080"
    depends_on:
      redpanda:
        condition: service_healthy
    restart: unless-stopped

  mongodb:
    image: mongo:8
    container_name: mongodb
    ports:
      - "127.0.0.1:27017:27017"
    volumes:
      - mongo-data:/data/db
    healthcheck:
      test: ["CMD", "mongosh", "--quiet", "--eval", "db.adminCommand('ping').ok"]
      interval: 5s
      timeout: 5s
      retries: 20
    restart: unless-stopped

volumes:
  redpanda-data:
  mongo-data:
```

## Glossary

| Term | Meaning |
|---|---|
| **Ask** (offer) | Lowest price a seller will accept right now |
| **Basis point (bp)** | 0.01%. A 4 bp spread on a $100 stock is 4 cents |
| **Bid** | Highest price a buyer will pay right now |
| **Blotter** | A live list of orders or trades |
| **Book (order book)** | All resting limit orders for one stock, sorted by price |
| **Buying power** | Cash available for new buys: cash minus what open buy orders have reserved |
| **Crossing the spread** | Pricing a buy at or above the ask (or a sell at or below the bid) so it trades at once |
| **DAY** | Time in force: the order rests until filled or cancelled |
| **Fat finger** | A typing mistake in an order, such as an extra zero |
| **Fill** (execution) | A trade of some or all of an order |
| **IOC** | Immediate or cancel: fill what you can now, cancel the rest |
| **Kill switch** | Control that blocks new orders and cancels all open ones |
| **Leaves quantity** | Quantity of an order still open |
| **Limit order** | Trade at this price or better |
| **Lot size** | Quantities must be multiples of this |
| **Mark / mark-to-market** | Valuing a position at the current market price |
| **Market order** | Trade now at the market price |
| **Mid** | Halfway between bid and ask |
| **OMS** | Order management system: accepts, checks and tracks orders |
| **P&L** | Profit and loss. Realized P&L is locked in by closing trades; unrealized is on open positions |
| **Price-time priority** | Best price trades first; at the same price, the earliest order trades first |
| **Resting order** | A limit order waiting on the book |
| **Self-trade (wash trade)** | An account trading with itself, which exchanges forbid |
| **Short position** | A negative position from selling shares you don't own |
| **Spread** | Ask minus bid |
| **Street liquidity** | In this system: the simulated rest of the market, available at the quote's bid and ask |
| **Tick size** | Smallest allowed price step (0.01 here) |
| **VWAP** | Volume-weighted average price: average price weighted by quantity traded |
