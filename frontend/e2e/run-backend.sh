#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PYTHON="${PYTHON:-}"
if [ -z "$PYTHON" ]; then
  if [ -x "$ROOT/.venv/bin/python" ]; then
    PYTHON="$ROOT/.venv/bin/python"
  elif command -v python >/dev/null 2>&1; then
    PYTHON="$(command -v python)"
  elif command -v python3 >/dev/null 2>&1; then
    PYTHON="$(command -v python3)"
  else
    echo "No Python interpreter found for the E2E backend." >&2
    exit 1
  fi
fi

RUNTIME="$ROOT/.e2e-runtime"
rm -rf "$RUNTIME"
mkdir -p "$RUNTIME"

export DATABASE_URL="sqlite:///$RUNTIME/e2e.db"
export DATA_DIR="$RUNTIME/data"
export ENCRYPTION_KEY="$("$PYTHON" -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())')"
export PUBLIC_BASE_URL="http://127.0.0.1:3100"
export COOKIE_SECURE=false
export ENVIRONMENT=test
export GMAIL_CLIENT_ID=""
export GMAIL_CLIENT_SECRET=""
export MICROSOFT_CLIENT_ID=""
export MICROSOFT_CLIENT_SECRET=""

cd "$ROOT/backend"
"$PYTHON" -m alembic upgrade head
exec "$PYTHON" -m uvicorn app.main:app --host 127.0.0.1 --port 8001 --no-access-log
