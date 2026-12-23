# Architecture

This document describes what the original engine actually does (verified from its source), how Privacy Manager wraps
it, and where the boundaries are.

## 1. Original engine audit

Repository: `f*ck_data_brokers` v1.0.0 (MIT). The engine package lives in `src/fuck_data_brokers`, with the single-file
launcher `fuck_data_brokers.py`. It targets Python 3.8+, has **no third-party dependencies**, and keeps all state in one
`state.json` inside `FDB_HOME` (default `~/.fuck_data_brokers`), with drafts and generated help pages in its `outbox/`.

### Modules and verified responsibilities

| Module | What it actually does |
| --- | --- |
| `storage.py` | Resolves `FDB_HOME` (rejects symlinks and `..`), creates private folders, loads/saves `state.json` with a `.bak` copy, writes files through temp-file replacement, and provides an advisory file lock (`one_at_a_time`). A damaged state file raises instead of silently starting fresh. |
| `registry.py` | Parses official California, Oregon and Texas registries into normalized broker entries; merges duplicate registrations with `name_key`/`one_company`; loads reviewed `more_brokers.json`, `platforms.json`, `telecom.json`; applies corrections (`dead`, `found`, `same`, `left_out`); produces the final `usable` dictionary. The bundled `data/brokers.json` is the snapshot used offline. Live updates fetch the California CSV only; Oregon/Texas are manual imports. |
| `roster.py` | Initializes/refreshes a profile's broker copy, applies exclusions and `moved_to` corrections, and exposes `registered`, `business`, `apps`, `skip` and `find_brokers` policy helpers. |
| `laws.py` | Maps residence (`place`) to the law quoted, letter wording (`LAW_TEXT`), deadline days (`DEADLINE_DAYS`) and complaint regulator. `covers(place, entry, key)` decides whether a broker entry is in scope for a jurisdiction. `applicable` handles date-sensitive transitions (Paraguay, India, Montenegro). |
| `regions.py` | Positive-list handling for Mainland China, Hong Kong, Macao and Taiwan: reviewed routes only, country aliases, visibility/eligibility and region-specific channel rules. |
| `coverage.py` | Verified market coverage for batch sending (US states, countries, EEA) and reviewed provider routes. Used by `registry`/`roster`/`tracker` to avoid sending where coverage is not documented. |
| `person.py` | Single profile (`name`, `email`, `email2`, `city`, `region`, `country`, `place`, `reply_only`, `alias_domain`) with validation. Produces per-broker catch-all addresses (`for_broker`) and lookup emails (`lookup_emails`). No street address, birthday or ID is ever in a letter. |
| `templates.py` | Writes first letters, regional letters, form text, reminders, answer letters, partial/“search again” letters and final notices from the profile + law + broker. |
| `outbound.py` | Writes `.eml` drafts, creates MIME messages (`ready_message`), sends over SMTP/STARTTLS/SSL with certificate verification, distinguishes provider rate limits from dead broker addresses, and calls `sent(item)` after each acceptance. Gmail/Graph API sending goes through `cloudmail.api_send`. |
| `records.py` | Generates `req-<8 hex>` references, logs request history, queues follow-up mail, and clears queued mail with correct reminder/final-notice bookkeeping. `unsent` resolves current broker addresses and skips left-out brokers. |
| `tracker.py` | The request state machine. `prepare` selects eligible brokers and writes drafts/forms; `mark_sent` starts the deadline clock; `send_all` sends queued mail (follow-ups first) with per-message persistence; `chase` generates reminders and complaint recommendations; `form_problem`/`form_demands_id` handle form failures and ID walls; `redraft` rewrites unsent letters after profile changes; `request_states` and `listing` expose states for chat/list. |
| `replies.py` | Deterministic reply classification from `REPLY_RULES` plus learned phrases. `read_reply` records the answer, updates request state, queues the engine's drafted answer/final notice/partial follow-up, and handles broker “moved address” replies only when the domain is the broker's own. `classify` returns kinds such as `received`, `done`, `no_record`, `suppressed`, `wants_id`, `wants_details`, `use_form`, `click_link`, `refused`, `bounced`, `moved`, `unclear`. |
| `inbound.py` | Read-only mailbox reading. Supports IMAP/STARTTLS/SSL and the Gmail/Graph clients. Matches mail to requests by reference in subject, `In-Reply-To`/`References` against stored `sent_ids`, broker domain (when unambiguous), bounces, and known privacy-request platforms. Ignores your own addresses, requires a broker's own domain, checks bounce authenticity and provider authentication results, and never changes a request on forged or ambiguous mail. |
| `gmail.py` / `cloudmail.py` / `mailapi.py` | Minimum API clients. Gmail uses a desktop OAuth loopback flow with PKCE and requests `gmail.send` + `gmail.readonly`; Graph uses Microsoft device code with `User.Read Mail.Send Mail.Read` (+ `offline_access` when remembering). `mailapi` bounds HTTPS calls, checks message IDs, and never includes response bodies or credentials in errors. |
| `mailsettings.py` / `vault.py` | Per-profile `mail.json` settings, environment overrides (`FDB_SMTP_*`, `FDB_IMAP_*`, `FDB_*_ACCESS_TOKEN`), and OS keychain storage for remembered passwords/refresh tokens. |
| `formcheck.py` / `pages.py` | Read-only form inspection and local send/forms pages. Forms are filled and submitted by the person; CAPTCHA/ID demands are not bypassed. |
| `simplelogin.py` | Optional SimpleLogin reverse-alias routing (`FDB_SIMPLELOGIN_API_KEY`). Not exposed in the web UI v1. |
| `batch.py` | One-time regional/optout-all batch plans. Not the same as the web campaign model. |
| `commands.py`, `cli.py`, `menu.py`, `prompts.py`, `intro.py` | The CLI/menu surface. Commands call the same `tracker`/`inbound`/`replies` functions. |
| `mcp_server.py` | MCP stdio server exposing the same tools to AI assistants. |

### Request lifecycle in the engine

1. **Generate:** `tracker.prepare` filters by location/coverage, channel, protection policies and duplicate history
   (`asked_keys`; a closed request can be retried after `AGAIN_DAYS = 180`). It writes a draft `.eml` (or form sheet)
   and generates the reference.
2. **Send:** `tracker.mark_sent` sets `sent_at`, `due_at` and logs “Sent. They have until …”; SMTP/API sending persists
   after each accepted message. A recipient refusal is recorded as a bounce and may switch the request to the broker's
   form. Provider rate limits stop the run without marking later messages.
3. **Chase:** `tracker.chase` writes one reminder after the law's approximate response interval (`first_wait` /
   `DEADLINE_DAYS`), and recommends a complaint route after continued silence or two refusals plus a final notice
   (`SILENCE_DAYS = 14`, `NOTICE_DAYS = 7`). It never writes to the same broker twice during a cycle.
4. **Reply:** `inbound.inbox` classifies new relevant mail through `replies.read_reply`; state may become `acknowledged`,
   `answered`, `done`, `no_record`, `suppressed`, `form`, `refused`, `bounced`, etc. Only `done`/`no_record` are treated
   as settled claims; `suppressed` explicitly means deletion is unconfirmed.
5. **Escalate:** `formproblem` (broken form / refuses details), `noid` (refuses an ID document) and `chase` connect the
   request to the complaint route for the jurisdiction.

### Verified limitations of the engine

- One profile per `FDB_HOME`; no users, roles or server isolation.
- State and drafts are plaintext JSON/EML in a local folder. Mail credentials are in the OS keychain or environment;
  OAuth tokens are not in the database originally.
- Brokers with only a web form are **not** submitted automatically; the person opens the form and pastes the text.
- Phone carriers require an explicit “this is my number” opt-in (`telecom`); app platforms are excluded unless named.
- The engine makes no claim to verify a deletion; it reports `done` as “they say deleted”.
- No built-in server, multi-account UI, browser dashboard or background service.
- SimpleLogin and MCP are CLI-oriented.
- The bundled broker list is refreshed by the engine CLI (`update-list`); the web app v1 reads the bundled snapshot offline.

## 2. Application architecture

```
┌──────────────────────────────┐      ┌──────────────────────────────┐
│ Next.js 15 frontend (app/)   │      │ FastAPI backend (backend/)   │
│ React 19 · TS · Tailwind     │─────▶│ /api proxy via route handler │
│ shadcn-style UI components   │      │ auth · profiles · campaigns  │
│ dark/light · responsive      │      │ brokers · inbox · activity   │
└──────────────────────────────┘      └───────────────┬──────────────┘
                                                      │
              ┌───────────────────────────────────────┼───────────────────────────────┐
              │                                       │                               │
      ┌───────▼────────┐                    ┌─────────▼─────────┐            ┌────────▼────────┐
      │ PostgreSQL 16  │                    │ Engine adapter +  │            │ Redis 7         │
      │ SQLAlchemy 2   │                    │ original engine   │            │ Celery worker + │
      │ Alembic        │                    │ per-profile FDB_  │◀───────────│ beat            │
      └────────────────┘                    │ HOME folders      │            └─────────────────┘
                                            └─────────┬─────────┘
                                                      │
                                         DATA_DIR/profiles/profile-<id>/
                                         state.json · .bak · outbox · pages · mail.json
```

### Backend (`backend/app`)

- `main.py` — FastAPI app, security headers, exception mapping, request logging (method/path/status only).
- `config.py` — environment settings (`DATABASE_URL`, `REDIS_URL`, `DATA_DIR`, `PUBLIC_BASE_URL`, OAuth credentials,
  encryption key, session lifetime, etc.).
- `models.py` — SQLAlchemy 2 models: users, sessions, OAuth states, email accounts, profiles, campaigns, campaign
  items, email messages, removal verifications, audit logs, notifications, automation settings.
- `database.py` — SQLAlchemy engine/session creation, SQLite foreign-key pragma for local tests, PostgreSQL in Docker.
- `crypto.py` — Fernet encryption of user credentials. Uses `ENCRYPTION_KEY` when set; otherwise creates a 0600 key
  file once under `DATA_DIR`.
- `security.py` / `deps.py` — Argon2 password hashing, opaque session tokens stored as SHA-256 hashes, per-session CSRF
  tokens, login throttling, ownership checks that return 404 for other users' resources.
- `schemas.py` — Pydantic input payloads.
- `engine_adapter.py` — the bridge to the original engine:
  - gives each application profile its own `FDB_HOME` (`DATA_DIR/profiles/profile-<id>`), mode 0700;
  - builds the engine profile from the DB profile plus the selected email account (sender = account address; known
    emails become `email2`, respecting `reply_only`);
  - loads the bundled broker catalog offline (`registry.gather` with a fetcher that returns no network data, then
    `registry.usable`); regional profiles use `regions.reviewed`;
  - serializes access with a process lock **and** the engine's own file lock;
  - writes `mail.json` (no secrets) and supplies OAuth access tokens / SMTP/IMAP passwords through the engine's existing
    environment-variable hooks, restoring the environment afterwards. No token is persisted in `mail.json`;
  - `preview()` calls `tracker.prepare` with the real selected keys, then returns generated drafts (never sent);
  - `send_first_requests()` / `send_followups()` call `tracker.send_all`;
  - `sync_mailbox()` calls `inbound.inbox` with a `on_message` observer that stores a sanitized copy of each message and
    the engine's classification; the engine still does the matching, sender checks and state changes;
  - `run_chase()`, `paste_reply()`, `redraft()`, `edit_request()`, `discard_drafts()`, `mark_forms_submitted()`;
  - `broker_overlay()` exposes per-profile request state and eligibility for the broker UI.
- `brokers.py` / `jurisdictions.py` — derive searchable catalog fields from engine data: source category, coverage,
  registry jurisdiction, email/form routes, legal coverage flags (GDPR/CCPA), evidence links, and profile overlay.
  Capabilities are not invented where the source has no route.
- Service layer (`services/`): `profiles`, `campaigns`, `inbox`, `requests`, `dashboard`, `account`, `notifications`,
  `audit`. Routers are thin.
- Routers (`routers/`): auth, meta, profiles, brokers, campaigns, requests, inbox, dashboard, activity, email accounts,
  settings/notifications/account export & deletion.
- Mail packages (`mail/`): `accounts.py` (credential encryption, OAuth refresh, IMAP validation), `oauth.py` (browser
  authorization-code + PKCE for Gmail/Graph, state bound to user, single use).
- Worker (`worker/`): Celery app with beat schedule (`sync_mailboxes` every `SYNC_TICK_MINUTES`, `process_followups`
  every `FOLLOWUP_TICK_MINUTES`, session/OAuth cleanup every 6h), task functions, and a no-Redis `run_once` helper.

### Frontend (`frontend/`)

- App Router pages under `app/(app)/`: dashboard, profiles, brokers, campaigns (list/new/detail), requests, inbox,
  email accounts, activity, notifications, settings; `/login` handles first-run setup and sign-in.
- `app/api/[...path]/route.ts` forwards browser `/api/*` calls to `BACKEND_URL` at runtime, preserving status,
  redirects and `Set-Cookie`. This keeps cookies same-origin and avoids CORS in deployment.
- `components/` — shadcn-style primitives (button, badge, card, dialog, input, select, switch, skeleton, toast),
  shell/sidebar, auth provider, status badges, semantic page components.
- `lib/api.ts` — fetch wrapper adding the CSRF header from the `pm_csrf` cookie, safe error extraction, 401 event.
- Fonts are local packages (Inter, Newsreader, JetBrains Mono); no external font or telemetry requests.

## 3. Database schema (summary)

| Table | Purpose |
| --- | --- |
| `users` | Local accounts with Argon2 hashes |
| `sessions` | Hashed session tokens with CSRF token, expiry |
| `oauth_states` | Short-lived PKCE state records, single use |
| `email_accounts` | Provider, address, status, encrypted credentials, IMAP/SMTP metadata, sync state |
| `profiles` | Identity data, known emails/aliases/phones, jurisdiction, optional assigned mailbox |
| `campaigns` / `campaign_items` | Campaigns and their generated requests, snapshots and states; unique `(campaign, broker)` |
| `email_messages` | Sanitized inbound/outbound message copies, classification, engine meaning, attention flag; unique `(account, message_id)` |
| `removal_verifications` | User-confirmed independent removal checks per profile/request |
| `audit_logs` | Append-only user activity without secrets or letter bodies |
| `notifications` | In-app reminders (deduplicated where useful) |
| `automation_settings` | Per-user sync/follow-up/auto-send/notifications switches |

Engine state remains authoritative for request lifecycle and drafts. The database mirrors request refs on campaign
items, stores conversation history, campaign grouping, verification and audit trail. `sync_campaign_items` and
`broker_overlay` reconcile both.

## 4. Data flow

### Preview → edit → send

1. User selects a profile, a connected email account and brokers in the UI.
2. `POST /api/campaigns` → `engine_adapter.preview` → `tracker.prepare` writes real drafts in the profile folder and
   returns refs/subjects/bodies. Eligibility, coverage, duplicate history and forms are decided by the engine.
3. Items are stored in `campaign_items`; the UI shows previews. `PATCH .../items/{id}` updates the engine request and
   rewrites its draft `.eml`; `DELETE` removes the draft from the engine.
4. `POST /api/campaigns/{id}/send` refreshes OAuth access if needed, builds `mail.json`, sets the engine's access
   token/password environment for the call, and calls `tracker.send_all(first_refs=...)`. The engine persists after
   each accepted message and records `sent_ids`; the app stores outbound message copies and audits the event.
5. Broker replies are read by the worker or “Sync now”: `inbound.inbox` matches/classifies/updates engine state, the
   observer stores the message text and classification; campaign item states are reconciled.

### Follow-ups

1. The worker (or “Run follow-up check”) calls `tracker.chase` for each profile. Due reminders are queued in engine
   `mail` and shown on the Requests page; complaint routes are surfaced as notifications/audit entries.
2. The user reviews and sends queued follow-ups (`send_all(first_letters=False)`), or enables automatic follow-up
   sending in Settings (off by default). First letters are never auto-sent by the worker.
3. Reminder/final-notice clocks remain owned by the engine.

### Profile isolation

- All queries are scoped by `user_id`; nested resources verify ownership. Cross-user access returns 404.
- Each profile has a separate engine directory. Engine state is never shared between profiles or users.
- Profiles cannot reference another user's mailbox; deleting an account removes every profile's directory.

## 5. Security considerations

See [SECURITY.md](SECURITY.md) for the full model. Key points:

- Passwords: Argon2id. Sessions: 256-bit random tokens stored hashed, HttpOnly + SameSite=Lax cookies, configurable
  `Secure`; other sessions revoked on password change.
- CSRF: double-submit token tied to the server-side session, required on every mutation; OAuth callback relies on a
  single-use state random bound to the user.
- Secrets: OAuth tokens and IMAP/SMTP passwords encrypted with Fernet before storage; never returned by APIs, never
  logged, never written to engine `mail.json`.
- Mail reading: original engine's sender/domain/thread/bounce checks are preserved; the web app adds nothing that would
  close a request on its own.
- HTML email is stored as plain text after stripping markup; the UI renders it as text, not HTML. No remote content.
- Server logs contain method/path/status and exception types only — no bodies, emails, tokens or query strings.
- No telemetry, no external AI, no third-party scripts or fonts.
- `COOKIE_SECURE` must be enabled behind HTTPS. The Docker stack binds the backend to localhost and exposes only the
  frontend by default.

## 6. Known limitations

Listed in [LIMITATIONS.md](LIMITATIONS.md). Architectural ones worth repeating here:

- Forms still require the person to submit them; the app tracks and times them but cannot fill CAPTCHA.
- The web app does not perform an independent listing scrape; “independently verified” is an explicit user action with
  an optional note, not an automated check.
- Phone carrier opt-ins, SimpleLogin side routing, MCP, and live registry refresh are CLI-only in v1.
- Background automation runs in the single `worker` service with embedded Celery Beat. For production-scale or
  multi-worker deployments, split beat into its own service and use per-profile locking considerations (engine
  operations are serialized within one process by a lock and across processes by the engine's file lock).
- Multi-user support is designed into the model, but the application is tuned for single-user self-hosting.
