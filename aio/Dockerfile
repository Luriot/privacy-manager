# Single-container image: Next.js frontend, FastAPI backend, background scheduler,
# SQLite database and profile data under /data. No external Postgres or Redis needed.

FROM node:22-bookworm-slim AS frontend-builder
WORKDIR /frontend
ENV NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    ENVIRONMENT=production \
    DATABASE_URL=sqlite:////data/privacy_manager.db \
    DATA_DIR=/data \
    BACKEND_URL=http://127.0.0.1:8000 \
    PUBLIC_BASE_URL=http://localhost:3000 \
    COOKIE_SECURE=false \
    NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN apt-get update \
    && apt-get install -y --no-install-recommends bash ca-certificates libstdc++6 libgcc-s1 \
    && rm -rf /var/lib/apt/lists/*

# Next.js standalone needs Node at runtime; copy the runtime from the same base
# used to build the frontend so no Node installation is needed in the Python image.
COPY --from=frontend-builder /usr/local/bin/node /usr/local/bin/node

WORKDIR /app
COPY pyproject.toml README.md LICENSE policy.md /app/engine/
COPY src /app/engine/src
COPY fuck_data_brokers.py /app/engine/fuck_data_brokers.py
RUN pip install /app/engine

COPY backend /app/backend
RUN pip install -r /app/backend/requirements.txt \
    && useradd --create-home --uid 10001 --shell /usr/sbin/nologin app \
    && mkdir -p /data /app/frontend \
    && chown -R app:app /app /data

COPY --from=frontend-builder --chown=app:app /frontend/.next/standalone/ /app/frontend/
COPY --from=frontend-builder --chown=app:app /frontend/.next/static/ /app/frontend/.next/static/
COPY --chown=app:app aio/entrypoint.sh /app/aio/entrypoint.sh
RUN chmod +x /app/aio/entrypoint.sh

USER app
WORKDIR /app/backend
VOLUME /data
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=5 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"

ENTRYPOINT ["/app/aio/entrypoint.sh"]
