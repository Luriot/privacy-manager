# Known limitations and remaining work

The first version is functional end to end, but it is deliberately honest about what it does not do.

## Product limitations

- **Forms are still manual.** Form-only brokers require you to open the broker's page, paste the prepared text, pass
  any CAPTCHA and submit. The app tracks the form sheet and its follow-up clock; it does not submit or bypass CAPTCHAs.
- **Form checking reads public pages synchronously.** `checkform` runs the engine's SSRF-hardened page reader in the
  request; a slow broker page can take up to the engine's network timeout. The engine's own form-parsing limitations
  still apply.
- **No automated proof of deletion.** “Independently verified” means *you* checked the live listing and recorded it.
  The app does not scrape broker sites to verify removals. The original engine reports broker claims as claims.
- **Account platforms are excluded from ordinary campaigns.** Platform letters need explicit naming and opt-in
  behavior from the engine, and are not exposed in the UI. Phone carriers have their own page and letter/form flow,
  not campaign selection.
- **No SimpleLogin routing in the UI.** `SimpleLogin` remains CLI-only (`FDB_SIMPLELOGIN_API_KEY`).
- **No MCP interface from the web app.** The original MCP server remains available through the CLI.
- **Bundled broker snapshot only.** The web app does not refresh the registry live; use the original engine CLI to
  update the lists, then rebuild the backend image. Regional reviewed lists are supported for China/Hong Kong/Macao/
  Taiwan profiles, but the full matrix of CLI regional routes is not exposed in the UI.
- **No phone-number or ID-document collection for forms.** The engine intentionally never sends an ID, birthday or
  street address in letters. Profiles store addresses/phones for reference; they are not injected into ordinary email
  letters.
- **Limited provider features.** Gmail/Graph support send + read; custom IMAP folder selection (`FDB_IMAP_FOLDERS`),
  Proton Bridge custom CA certificates, and Microsoft device-code sign-in are CLI features, not UI settings. The web
  OAuth apps must be Web applications with the redirect URIs in [OAUTH_SETUP.md](OAUTH_SETUP.md).
- **Google verification.** A publicly distributed Gmail OAuth app using `gmail.readonly` needs Google verification and
  a security assessment; Testing-mode refresh tokens for external users expire after 7 days. Self-hosters using their
  own application privately are not affected. This is documented, not worked around.
- **Microsoft consent.** Tenant policies may require administrator consent for the delegated scopes.
- **Email content is stored in plain text in the database** (protected by ownership checks, not application-level
  per-row encryption). PostgreSQL volume encryption or full-disk encryption is the operator's responsibility.
- **No 2FA/TOTP or SSO.** Local password account only. No password reset email flow (self-hosted; reset via database or
  recreate).
- **No user invitations or admin UI.** Additional accounts require `ALLOW_REGISTRATION=true` and self-registration.
- **Single-user tuning.** The schema supports multiple users and multiple profiles; the UI/worker are tuned for small
  self-hosted installations. Login throttling is in-process (not distributed).
- **Email aliases/catch-all domains** (`alias_domain`) are preserved by state import and used by the engine, but are
  not editable from the profile form yet; per-broker sender addresses are likewise engine-managed.
- **Upstream engine's `place` model** requires selecting one jurisdiction per profile; changes to a profile affect new
  and unsent letters, not already sent ones. This is intentional and matches the engine.
- **No mobile app.** Responsive web UI only, desktop-first.

## Operational limitations

- **Worker runs Celery Beat inside the worker container** (`worker -B`). For larger deployments, split beat into its own
  service. Only one beat scheduler should run.
- **Cross-process engine concurrency.** Engine calls are serialized inside one process by a Python lock and across
  processes by the engine's `state.lock` file lock. The adapter still sets `FDB_HOME` per call; two different profiles
  can be processed by the same worker, one at a time.
- **No rate limiting on API endpoints** beyond login throttling and the engine's own per-message send delay (2 seconds
  between sends) and provider limits. The engine stops when a provider reports a sending limit.
- **Docker Compose was validated structurally but not started in the development environment** used to build this
  milestone (no Docker daemon). The image builds, Compose stack and migrations should be verified on a Docker host.
- **The all-in-one image uses SQLite and an internal periodic scheduler** instead of PostgreSQL, Celery and Redis. It
  targets a single user or small household on one NAS; the Compose stack remains the multi-user option. Back up the
  whole `/data` volume (database, profile data and encryption key) together. The published AIO image is `linux/amd64`.
- **PostgreSQL is required in the bundled stack**; SQLite is supported for local development/tests. Some SQLite
  behavior (foreign keys) is enabled explicitly; backups for SQLite mean copying the database file and data folder.
- **State import is `state.json` only.** The UI imports the engine state JSON into a new profile, preserving requests,
  broker notes, queued mail and history. Old `outbox/` files, `mail.json`, credentials, mail settings and additional
  engine folders are not copied. Unsent letters are redrafted where possible; connect a mailbox separately.
- **OAuth token revocation for Microsoft** is not automatic (no provider endpoint used); local tokens are deleted.
- **Logging** is standard application logging to container stdout; no log shipping or retention policy is included.
- **No structured notification channels** (email/push); notifications are in-app only.
- **Backups** are documented but no automated backup job is included.
- **Frontend build** requires `NODE_ENV=production` for `next build`; the Dockerfile sets it. Local shells that export
  `NODE_ENV=development` can cause confusing prerender errors — override it.
- **Testing** covers backend and engine with mocks and a Playwright browser E2E suite. A staging test for a real
  IMAP/SMTP provider exists under `backend/tests/staging` but is skipped unless `STAGING_*` credentials are provided;
  real Gmail/Microsoft OAuth and live provider connections were not exercised in this environment.

## Possible next steps

1. Live registry refresh button/worker job using the engine's `roster.load_brokers`, with a provenance/diff view.
2. Platform campaign support in the UI (reusing app policy helpers).
3. Automated independent verification checks for public listing URLs, with explicit user opt-in and no aggressive
   scraping.
4. Per-user OAuth app credentials stored encrypted, and optional admin-managed workspace mode.
5. Separate Celery beat service; notification channels (email/Web Push) with opt-in.
6. SimpleLogin and Proton Bridge (custom CA) support in the web account UI.
7. Field-level database encryption / encrypted PostgreSQL volume guidance beyond docs.
8. Multi-factor authentication and password reset workflow.
