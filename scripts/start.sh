#!/usr/bin/env bash
# Starts the services in the background. Logs go to logs/<service>.log, PIDs to logs/<service>.pid.
# Usage: scripts/start.sh [--no-bots]   (build first with: mvn -q package -DskipTests)
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p logs

start() {
  local name=$1 jar=$2
  if [[ -f logs/$name.pid ]] && kill -0 "$(cat logs/$name.pid)" 2>/dev/null; then
    echo "$name already running (pid $(cat logs/$name.pid))"
    return
  fi
  [[ -f $jar ]] || { echo "Missing $jar: run 'mvn -q package -DskipTests' first" >&2; exit 1; }
  nohup java -XX:+UseZGC -jar "$jar" > "logs/$name.log" 2>&1 &
  echo $! > "logs/$name.pid"
  echo "started $name (pid $!)"
}

wait_for_oms() {
  for _ in $(seq 1 60); do
    curl -sf http://localhost:${OMS_PORT:-8090}/api/health > /dev/null && return
    sleep 0.5
  done
  echo "OMS did not come up; see logs/oms.log" >&2
  exit 1
}

start matching-engine matching-engine/target/matching-engine.jar
start oms oms/target/oms.jar
wait_for_oms
start marketdata-sim marketdata-sim/target/marketdata-sim.jar
if [[ "${1:-}" != "--no-bots" ]]; then
  sleep 2   # let quotes arrive so bots can price orders
  start bots bots/target/bots.jar
fi
echo "OMS API: http://localhost:${OMS_PORT:-8090}/api   Deephaven: http://localhost:10000/ide/"
