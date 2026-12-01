#!/bin/sh
set -eu

export DATA_DIR="${DATA_DIR:-/app/data}"
mkdir -p "$DATA_DIR"

SYNC=/usr/local/bin/omniroute_sync.py
APP_ENTRY=/app/check-permissions.sh

echo "[entrypoint] restore phase"
python3 "$SYNC" restore

echo "[entrypoint] starting push loop (interval ${SYNC_INTERVAL:-300}s)"
python3 "$SYNC" loop &
LOOP_PID=$!

echo "[entrypoint] starting app: $*"
"$APP_ENTRY" "$@" &
APP_PID=$!

shutdown() {
  echo "[entrypoint] SIGTERM received, stopping app"
  kill -TERM "$APP_PID" 2>/dev/null || true
  wait "$APP_PID" 2>/dev/null || true
  echo "[entrypoint] final push attempt"
  python3 "$SYNC" push-once || true
  kill -TERM "$LOOP_PID" 2>/dev/null || true
  exit 0
}
trap shutdown TERM INT

set +e
wait "$APP_PID"
APP_CODE=$?
set -e

kill -TERM "$LOOP_PID" 2>/dev/null || true
exit "$APP_CODE"
