#!/usr/bin/env bash
# Stops the services started by start.sh.
cd "$(dirname "$0")/.."
for name in bots marketdata-sim oms matching-engine; do
  pidfile=logs/$name.pid
  if [[ -f $pidfile ]]; then
    pid=$(cat "$pidfile")
    if kill "$pid" 2>/dev/null; then echo "stopped $name (pid $pid)"; fi
    rm -f "$pidfile"
  fi
done
