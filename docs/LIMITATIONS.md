# Known limitations and remaining work

The first version is functional end to end, but it is deliberately honest about what it does not do.

## Product limitations

- **Forms are still manual.** Form-only brokers require you to open the broker's page, paste the prepared text, pass
  any CAPTCHA and submit. The app tracks the form sheet and its follow-up clock; it does not submit or bypass CAPTCHAs.
- **Form-problem and ID-wall follow-up flows are CLI-only.** The engine's `formproblem` (broken form / refuses extra
  details) and `noid` (declines an ID demand) commands, and `checkform` page inspection, are not exposed in the web UI
  yet. A broker that responds with an ID demand is flagged as needing attention and can still be answered by pasting
  the reply and reviewing the engine's queued answer on the Requests page.
- **No automated proof of deletion.** “Independently verified” means *you* checked the live listing and recorded it.
  The app does not scrape broker sites to verify removals. The original engine reports broker claims as claims.
- **Account platforms and phone carriers are excluded from campaigns.** Platform letters need explicit naming and
  opt-in behavior from the engine; carriers require a “this is my number” flow. The broker list shows them with reasons,
  but the v1 UI does not expose the carrier phone opt-in or per-platform targeting.
- **No SimpleLogin routing in the UI.** `SimpleLogin` remains CLI-only (`FDB_SIMPLELOGIN_API_KEY`).
- **No MCP interface from the web app.** The original MCP server remains available through the CLI.
- **Bundled broker snapshot only.** The web app does not refresh the registry live; use the original engine CLI/CI to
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
- **Email aliases/catch-all domains** (`alias_domain`) and per-broker sender addresses from the engine are not exposed
  as profile fields in the UI (the `reply_only` flag is).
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
- **PostgreSQL is required in the bundled stack**; SQLite is supported for local development/tests. Some SQLite
  behavior (foreign keys) is enabled explicitly; backups for SQLite mean copying the database file and data folder.
- **No formal migration of existing CLI state.** The web app starts with its own profiles and imported bundled broker
  data. Importing an existing `~/.fuck_data_brokers/state.json` is not implemented. Use the CLI for existing records,
  or keep using separate folders for each person as the original documentation recommends.
- **OAuth token revocation for Microsoft** is not automatic (no provider endpoint used); local tokens are deleted.
- **Logging** is standard application logging to container stdout; no log shipping or retention policy is included.
- **No structured notification channels** (email/push); notifications are in-app only.
- **Backups** are documented but no automated backup job is included.
- **Frontend build** requires `NODE_ENV=production` for `next build`; the Dockerfile sets it. Local shells that export
  `NODE_ENV=development` can cause confusing prerender errors — override it.
- **Testing** covers backend and engine thoroughly with mocks; the browser UI was type-checked and built, not covered
  by automated browser/E2E tests, and real Gmail/Microsoft OAuth and SMTP/IMAP connections were not exercised against
  live providers in this environment.

## Possible next steps

1. Browser E2E tests (Playwright) against a Compose deployment.
2. Live registry refresh button/worker job using the engine's `roster.load_brokers`, with a provenance/diff view.
3. Carrier opt-in and platform campaign support in the UI (reusing `telecom` and app policy helpers).
4. Automated independent verification checks for public listing URLs, with explicit user opt-in and no aggressive
   scraping.
5. Per-user OAuth app credentials stored encrypted, and optional admin-managed workspace mode.
6. Separate Celery beat service; notification channels (email/Web Push) with opt-in.
7. SimpleLogin and Proton Bridge (custom CA) support in the web account UI.
8. Import/export of existing engine `state.json` folders.
9. Field-level database encryption / encrypted PostgreSQL volume guidance beyond docs.
10. Multi-factor authentication and password reset workflow.
