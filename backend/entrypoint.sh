#!/bin/sh
set -eu

# Bring the schema up to date before serving requests. The worker starts only after
# the backend is healthy, so migrations run exactly once per deployment.
alembic upgrade head

exec "$@"
