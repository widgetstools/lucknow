# Server

All backend code for the Lucknow trading demo. Run every command below from this folder.

| Folder | Contents | Entry point |
|---|---|---|
| `common/` | Event records, Kafka topic names, Kafka/MongoDB helpers, reference data | – |
| `marketdata-sim/` | Market data simulator | `com.lucknow.md.MarketDataSimulator` |
| `oms/` | Order management system: REST API on port 8090, risk checks, positions | `com.lucknow.oms.OmsMain` |
| `matching-engine/` | Order books and matching | `com.lucknow.engine.EngineMain` |
| `bots/` | Random demo orders through the REST API | `com.lucknow.bots.BotsMain` |
| `deephaven/app.d/` | Deephaven script with the live tables (mounted into the Deephaven container) | `trading.py` |
| `scripts/` | `start.sh` and `stop.sh` | – |
| `logs/` | Logs and PIDs written by `start.sh` (not in git) | – |

Build and test:

```bash
mvn -q package
```

Start (add `--no-bots` for a quiet market) and stop:

```bash
scripts/start.sh
```

```bash
scripts/stop.sh
```

The Docker stack (Redpanda, MongoDB, Deephaven) must be running first. See the
[tutorial](../docs/tutorial.md) for the full walkthrough and the
[architecture guide](../docs/architecture.md) for how the pieces fit together.
