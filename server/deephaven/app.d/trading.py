"""Live views of the Lucknow trading demo, built from the Kafka topics.

Loaded automatically by Deephaven application mode. Every table below shows up in the
Deephaven IDE (http://localhost:10000/ide/) under Panels.

Order and execution history is read from the start of each topic, so these views include
earlier runs too. The OMS keeps state in memory only, so after an OMS restart its REST
positions start from zero while these views still show everything.
"""
from deephaven import agg
from deephaven import dtypes as dht
from deephaven.stream.kafka import consumer as kc

KAFKA = {"bootstrap.servers": "redpanda:9092"}
OPEN_STATUSES = "`PENDING_NEW`, `NEW`, `PARTIALLY_FILLED`, `PENDING_CANCEL`"


def _consume(topic, columns, table_type, offsets):
    """Consume a JSON topic. columns maps JSON field -> (column name, type)."""
    return kc.consume(
        KAFKA,
        topic,
        offsets=offsets,
        key_spec=kc.KeyValueSpec.IGNORE,
        value_spec=kc.json_spec(
            {col: dtype for col, dtype in columns.values()},
            mapping={field: col for field, (col, _) in columns.items()},
        ),
        table_type=table_type,
    ).drop_columns(["KafkaPartition", "KafkaOffset", "KafkaTimestamp"])


def _with_time(t, src="TsNanos", dst="Timestamp"):
    return t.update_view([f"{dst} = epochNanosToInstant({src})"]).drop_columns([src])


# ---- market data -------------------------------------------------------------------------------

_QUOTE_COLS = {
    "symbol": ("Symbol", dht.string),
    "bid": ("Bid", dht.double),
    "ask": ("Ask", dht.double),
    "bidSize": ("BidSize", dht.int64),
    "askSize": ("AskSize", dht.int64),
    "last": ("Last", dht.double),
    "seq": ("Seq", dht.int64),
    "tsNanos": ("TsNanos", dht.int64),
}

_quote_ticks = _consume("md.quotes", _QUOTE_COLS, kc.TableType.blink(), kc.ALL_PARTITIONS_SEEK_TO_END)

# Latest quote per symbol.
quotes = _with_time(
    _quote_ticks.last_by("Symbol").update(["Mid = (Bid + Ask) / 2", "SpreadBps = (Ask - Bid) / Mid * 10000"])
).sort("Symbol")

# Recent ticks for charting (last 200k quotes, about 1000 per symbol).
quote_history = _with_time(
    _consume("md.quotes", _QUOTE_COLS, kc.TableType.ring(200_000), kc.ALL_PARTITIONS_SEEK_TO_END)
    .update_view(["Mid = (Bid + Ask) / 2"])
)

# ---- orders ------------------------------------------------------------------------------------

order_events = _with_time(
    _with_time(
        _consume(
            "orders.events",
            {
                "orderId": ("OrderId", dht.string),
                "clientOrderId": ("ClientOrderId", dht.string),
                "account": ("Account", dht.string),
                "symbol": ("Symbol", dht.string),
                "side": ("Side", dht.string),
                "orderType": ("OrderType", dht.string),
                "tif": ("Tif", dht.string),
                "qty": ("Qty", dht.int64),
                "limitPrice": ("LimitPrice", dht.double),
                "status": ("Status", dht.string),
                "filledQty": ("FilledQty", dht.int64),
                "leavesQty": ("LeavesQty", dht.int64),
                "avgPx": ("AvgPx", dht.double),
                "reason": ("Reason", dht.string),
                "version": ("Version", dht.int32),
                "createdNanos": ("CreatedNanos", dht.int64),
                "updatedNanos": ("UpdatedNanos", dht.int64),
            },
            kc.TableType.append(),
            kc.ALL_PARTITIONS_SEEK_TO_BEGINNING,
        ),
        "CreatedNanos",
        "Created",
    ),
    "UpdatedNanos",
    "Updated",
)

# Order blotter: latest state of every order, newest first.
orders = order_events.last_by("OrderId").sort_descending("Created")
open_orders = orders.where(f"Status in {OPEN_STATUSES}")
rejected_orders = orders.where("Status == `REJECTED`").view(["Created", "OrderId", "Account", "Symbol", "Side", "Qty", "LimitPrice", "Reason"])
order_status_counts = orders.count_by("Orders", by=["Status"])

# ---- executions, positions and P&L -------------------------------------------------------------

executions = _with_time(
    _consume(
        "executions",
        {
            "execId": ("ExecId", dht.string),
            "orderId": ("OrderId", dht.string),
            "account": ("Account", dht.string),
            "symbol": ("Symbol", dht.string),
            "side": ("Side", dht.string),
            "qty": ("Qty", dht.int64),
            "price": ("Price", dht.double),
            "liquidity": ("Liquidity", dht.string),
            "tsNanos": ("TsNanos", dht.int64),
        },
        kc.TableType.append(),
        kc.ALL_PARTITIONS_SEEK_TO_BEGINNING,
    )
)

fills = executions.sort_descending("Timestamp")

# Net position per account and symbol, marked to the live mid.
# PnL = cash spent/received on fills + current value of the position (realized + unrealized).
positions = (
    executions.update_view([
        "SignedQty = Side == `BUY` ? Qty : -Qty",
        "CashFlow = -SignedQty * Price",
        "Notional = Qty * Price",
    ])
    .agg_by(
        [
            agg.sum_(["NetQty = SignedQty", "CashFlow", "TradedNotional = Notional"]),
            agg.count_("Fills"),
        ],
        by=["Account", "Symbol"],
    )
    .natural_join(quotes, on="Symbol", joins="Mark = Mid")
    .update_view(["MarketValue = NetQty * Mark", "PnL = CashFlow + MarketValue"])
    .sort(["Account", "Symbol"])
)

pnl_by_account = (
    positions.view(["Account", "MarketValue", "PnL", "TradedNotional", "Fills"])
    .sum_by("Account")
    .sort_descending("PnL")
)

# Per-symbol fill activity. A book trade between two client orders counts once per side.
symbol_activity = (
    executions.agg_by(
        [
            agg.sum_("FilledQty = Qty"),
            agg.weighted_avg("Qty", "Vwap = Price"),
            agg.count_("Fills"),
            agg.count_where("StreetFills", "Liquidity == `STREET`"),
        ],
        by="Symbol",
    )
    .natural_join(quotes, on="Symbol", joins="Mid")
    .sort_descending("FilledQty")
)

# ---- export ------------------------------------------------------------------------------------
# Application mode only shows tables that are exported explicitly.
from deephaven.appmode import get_app_state  # noqa: E402

_app = get_app_state()
for _name in [
    "quotes", "quote_history",
    "orders", "open_orders", "rejected_orders", "order_status_counts", "order_events",
    "fills", "positions", "pnl_by_account", "symbol_activity",
]:
    _app[_name] = globals()[_name]
