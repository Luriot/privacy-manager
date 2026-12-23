# Privacy Manager

A self-hosted, open-source dashboard for getting your personal data removed from data brokers. It keeps the original
[`f*ck_data_brokers`](docs/UPSTREAM_README.md) engine — its real legal letters, broker registry, deadline logic and
deterministic reply reader — and wraps it in a modern web application for people who do not want to use a terminal.

- **Local ownership.** Profiles, letters, replies and mail credentials stay on your server.
- **No mandatory SaaS, paid API or AI service.** The broker list is bundled; Gmail, Outlook and IMAP/SMTP are optional.
- **Honest status.** A sent email is *never* shown as a deletion. Broker claims, independent verification, form sheets and bounces are separate states.
- **Built for real use.** Batch campaigns, editable request previews, duplicate prevention, inbox classification, follow-ups, audit history, export and complete deletion.

> **License & attribution:** MIT. The engine and broker data come from
> [gary23w/f-ck_data_brokers](https://github.com/gary23w/f-ck_data_brokers) by The f*ck_data_brokers contributors.
> The original README is preserved at [docs/UPSTREAM_README.md](docs/UPSTREAM_README.md) and its policy at
> [policy.md](policy.md). Local Git history keeps all upstream commits. The only engine change is an optional inbox
> observer hook (`inbound.inbox(..., on_message=...)`) so the web app can store conversation history without changing how
> the engine classifies or acts on replies.

## Quick start (Docker Compose)

Requirements: Docker Engine with the Compose plugin.

```sh
cp .env.example .env
# Edit .env: set a URL-safe POSTGRES_PASSWORD (e.g. `openssl rand -hex 24`) and review PUBLIC_BASE_URL.
# For HTTPS deployments set COOKIE_SECURE=true and PUBLIC_BASE_URL=https://your.domain
docker compose up -d
```

Open **http://localhost:3000** and create the local administrator account on first launch.

Services:

| Service | Purpose | Persistence |
| --- | --- | --- |
| `frontend` | Next.js UI and `/api` proxy (port 3000) | — |
| `backend` | FastAPI application + engine adapter (port 8000, bound to localhost) | `backend_data:/data` |
| `worker` | Celery worker + beat: inbox sync, follow-up generation | `backend_data:/data` |
| `db` | PostgreSQL 16 | `postgres_data` |
| `redis` | Celery broker / result store | `redis_data` |

The backend runs Alembic migrations on start. Only the frontend is reachable from other machines by default.

### Email accounts

1. Open **Email accounts**.
2. Connect Gmail or Microsoft Outlook via OAuth, or connect any IMAP/SMTP mailbox with an app password.
3. Assign a mailbox to a profile (or choose one per campaign).
4. Use **Sync now** or let the worker sync on a schedule.

OAuth is bring-your-own-application: no client ID or secret is bundled. The full setup, scopes, redirect URIs and
Google verification requirements are in [docs/OAUTH_SETUP.md](docs/OAUTH_SETUP.md).

## What is in the application

- **Dashboard** — brokers identified, generated/sent/pending requests, broker-confirmed removals, independently verified
  removals, failed deliveries, responses needing attention, pipeline view, upcoming follow-ups, recent activity.
- **Profiles** — name, jurisdiction, location, multiple email addresses, aliases, phone numbers, address and extra
  fields; one isolated engine folder and request history per profile.
- **Brokers** — search and filter the original verified list by country, jurisdiction, category, removal method,
  status and eligibility; evidence and capability badges; detail view.
- **Campaigns** — select a profile and sending mailbox, pick brokers, generate real engine drafts, edit subject/body,
  remove individual drafts, confirm send, mark form sheets submitted, cancel/delete drafts.
- **Inbox** — relevant replies from connected mailboxes classified by the original engine, original text preserved as
  plain text, attention flags, review action; paste a reply manually when sync misses one.
- **Requests & follow-ups** — real request states, deadlines, queued reminders, manual chase run, review-before-send
  follow-ups, independent removal verification.
- **Automation** — scheduled inbox sync, follow-up generation, optional automatic follow-up sending (off by default),
  notifications.
- **Activity & export** — searchable/filterable audit history with CSV/JSON export and a full personal-data export.
- **Security** — local authentication with Argon2, server-side sessions, CSRF tokens, encrypted OAuth tokens and mail
  passwords, no telemetry, complete account/profile deletion.
- **UI** — responsive, sidebar navigation, dark/light themes, loading/empty/error states, confirmation dialogs.

See [docs/FEATURES.md](docs/FEATURES.md) for the complete list and [docs/LIMITATIONS.md](docs/LIMITATIONS.md) for
what is deliberately not implemented yet.

## Local development

The repository contains two test suites: the original engine's 518 tests and the new backend tests (25 tests).

### Backend

```sh
python3 -m venv .venv
.venv/bin/pip install -e .                 # the original engine (no dependencies)
.venv/bin/pip install -r backend/requirements-dev.txt
cd backend
DATABASE_URL=sqlite:///./data/privacy_manager.db \
DATA_DIR=./data \
../.venv/bin/alembic upgrade head
../.venv/bin/uvicorn app.main:app --reload --port 8000
```

Run the backend tests:

```sh
cd backend
../.venv/bin/pytest -q tests
```

Run the original engine tests from the repository root:

```sh
.venv/bin/python -m unittest
```

### Frontend

```sh
cd frontend
npm install
npm run dev          # http://localhost:3000, proxies /api to http://127.0.0.1:8000
# production check
NODE_ENV=production npm run build
```

Set `BACKEND_URL` if the backend is not on `http://127.0.0.1:8000`.

### Background worker without Docker

```sh
cd backend
../.venv/bin/celery -A app.worker.celery_app worker -B --loglevel=INFO   # needs Redis
# or run the three jobs once:
../.venv/bin/python -m app.worker.run_once
```

### Docker build verification

```sh
docker compose config        # validates compose + .env interpolation
docker compose build
docker compose up -d
```

## Configuration

All configuration is environment-based; see [.env.example](.env.example). Important values:

| Variable | Default | Notes |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | required in Compose | Database password |
| `PUBLIC_BASE_URL` | `http://localhost:3000` | Public frontend origin; used for OAuth redirects |
| `COOKIE_SECURE` | `false` | Set `true` behind HTTPS |
| `ENCRYPTION_KEY` | generated in data volume | Fernet key for stored credentials; set explicitly to survive volume loss |
| `ALLOW_REGISTRATION` | `false` | Allow additional local accounts after the first |
| `GMAIL_CLIENT_ID/SECRET` | empty | Enables Gmail OAuth |
| `MICROSOFT_CLIENT_ID/SECRET/TENANT` | empty / `common` | Enables Microsoft Graph OAuth |
| `DATA_DIR` | `/data` in Docker | Engine folders live under `profiles/profile-<id>` |

Never commit `.env`, the encryption key or the data volume.

## Data, backup and deletion

- The database stores accounts, profiles, campaigns, classified message copies, notifications, audit logs and encrypted
  credentials.
- The engine stores each profile's `state.json`, drafts and pages under `DATA_DIR/profiles/profile-<id>` (mode 0700).
- OAuth refresh tokens and mail passwords are encrypted with Fernet before storage and never returned by the API.
- **Export:** Settings → *Export all my data* (JSON); Activity has CSV/JSON export.
- **Delete:** delete a single profile or the whole account from the UI. Account deletion removes database rows, all
  engine folders, stored credentials, sessions and audit history (and attempts Google token revocation).
- **Backup:** back up the PostgreSQL volume and the backend data volume together; keep the encryption key separately
  from the backup. A database backup alone is not enough to keep drafts/outbox history; a data-volume backup alone is
  not enough for accounts/campaigns. Restore both, then run `alembic upgrade head`.

More detail: [docs/SECURITY.md](docs/SECURITY.md).

## Testing and verification

Verified in the development environment:

- Original engine: `python -m unittest` → **518 tests OK** (2 skipped).
- Backend: `pytest -q tests` → **25 passed**.
- Frontend: `tsc --noEmit` and `NODE_ENV=production npm run build` succeed.
- Alembic: `upgrade head`, `downgrade base`, and `upgrade head` again on a fresh SQLite database succeed.
- End-to-end backend test with a mocked email provider: profile → campaign preview → send → reply sync → broker
  confirmed → independent verification; plus duplicate prevention, follow-ups and deletion.

Docker was not available in the development environment, so the Compose stack could not be started here. The Compose
file and both Dockerfiles are provided and validated structurally; run `docker compose build && docker compose up -d`
on a host with Docker to verify the full deployment.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — engine audit, application architecture, integration points, data flow.
- [docs/SECURITY.md](docs/SECURITY.md) — data at rest, auth, CSRF, encryption, deletion, backups, OAuth verification.
- [docs/OAUTH_SETUP.md](docs/OAUTH_SETUP.md) — Google and Microsoft OAuth applications, scopes, redirect URIs.
- [docs/FEATURES.md](docs/FEATURES.md) — implemented features.
- [docs/LIMITATIONS.md](docs/LIMITATIONS.md) — known limitations and remaining work.
- [docs/UPSTREAM_README.md](docs/UPSTREAM_README.md) — original engine documentation.

## A note on honesty

The original project is deliberately careful: it reports “they say deleted”, never “deleted”, and it never sends your
street address, birthday or ID, never clicks a broker's link and never solves a CAPTCHA. This application preserves
that behavior. A dashboard badge is only as strong as the evidence under it.
