#!/usr/bin/env bash
set -euo pipefail

cd /app/backend
alembic upgrade head

pids=()

uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log &
pids+=("$!")

python -m app.worker.aio_scheduler &
pids+=("$!")

cd /app/frontend
node server.js &
pids+=("$!")

terminate() {
  trap - TERM INT EXIT
  kill -TERM "${pids[@]}" 2>/dev/null || true
  wait 2>/dev/null || true
}
trap terminate TERM INT EXIT

set +e
wait -n "${pids[@]}"
status=$?
set -e
terminate
exit "$status"
