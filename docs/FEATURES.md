# Implemented features

Status of the first functional version (v0.1.0).

## Authentication and security

- First-run local administrator setup; optional additional accounts via `ALLOW_REGISTRATION=true`.
- Argon2id password hashing, minimum length 12, password change flow.
- Server-side sessions with hashed tokens, HttpOnly/SameSite cookies, expiry and logout.
- Per-session CSRF double-submit token required for every mutation.
- Login throttling and generic login errors.
- Ownership checks on every profile-scoped resource; cross-user access returns 404.
- Fernet encryption of OAuth tokens and IMAP/SMTP passwords at rest; no token/password ever returned by the API.
- OAuth authorization-code + PKCE flows for Gmail and Microsoft Graph, single-use state bound to the initiating
  browser by an HttpOnly nonce cookie.
- Login attempts reserved before password verification; unknown emails still run Argon2 for the same work as wrong
  passwords.
- SMTP/IMAP destinations are checked against loopback/private/link-local addresses at account creation and again
  before engine connections, with an explicit `MAIL_ALLOWED_HOSTS` override for local mail bridges.
- Security headers, no-store caching on API responses, request logging without personal data.
- Complete account deletion (password + typed confirmation) and per-profile deletion, including engine folders.
- Full personal data export (JSON) that excludes credentials.
- No telemetry, no external AI calls, no third-party frontend scripts/fonts.

## Identity and profiles

- Multiple profiles per user with full isolation (database + per-profile `FDB_HOME`).
- Fields: full name, primary email, additional emails, jurisdiction/law selection, country, city/region, street
  addresses, postal code, aliases, phone numbers, reply-only flag, arbitrary extra fields, optional assigned mailbox.
- Jurisdiction/country/region consistency validation using the engine's own coverage rules.
- Unsent requests are redrafted automatically when a profile changes (engine `tracker.redraft`).
- Import an existing Python engine `state.json` into a new isolated profile; requests, broker notes, queued mail and
  history are copied, while credentials and old filesystem paths are not. `reply_only` and `alias_domain` are preserved.

## Email accounts

- Gmail OAuth 2.0 (send + read-only scopes).
- Microsoft Outlook / Microsoft Graph OAuth 2.0.
- Generic IMAP/SMTP with app password and TLS (`starttls`/`ssl`).
- Multiple connected accounts, encrypted credentials, token refresh, status/last error, last sync.
- Disconnect removes credentials and attempts Google revocation; profiles/campaigns are unassigned.
- Manual "Sync now" and scheduled background sync.
- Bring-your-own OAuth application through environment variables; documentation of Google verification requirements.

## Broker database

- Searchable list built from the original bundled verified sources (registries, reviewed brokers, platforms, carriers).
- Filters: country, jurisdiction/coverage, category, removal method (email/form/GDPR/CCPA), status, eligibility.
- Per-broker detail: privacy email, website, removal/form page, evidence link, source, checked date, coverage,
  capabilities, required subject wording, other mechanisms.
- Profile overlay: real request status, request reference, current campaign eligibility.
- Capability flags derived only from engine data and legal coverage; no invented broker procedures.
- Regional reviewed lists are used for China/Hong Kong/Macao/Taiwan profiles.

## Removal campaigns

- Select profile and sending mailbox, browse/search/filter eligible brokers, select individual or multiple brokers.
- Generate real engine drafts: legal letters for email routes, form sheets for form-only brokers.
- Preview, edit subject and body of any unsent request, remove individual drafts, cancel/delete draft campaigns.
- Duplicate prevention via the engine's request history (including across campaigns) and one item per broker per campaign.
- Skipped brokers are reported with the engine's reason (already requested, not covered, opt-in needed, platform, …).
- Confirm-before-send dialog with recipient count and mailbox; partial progress is reconciled if sending stops.
- Form sheets include the broker page link and a "mark submitted" action that starts the engine's clock.
- Campaign status and item states are reconciled from engine state; independent verification is a separate state.
- A request draft created outside a campaign (for example from an imported state, an ID-wall answer or a phone carrier)
  can be reviewed and sent directly from the Requests page.

## Inbox and response processing

- Centralized message list with search, profile, classification, direction and attention filters.
- Mailbox sync reuses the original engine's matching, sender/domain checks, bounce authenticity checks and
  `replies.read_reply` classification; only relevant messages are downloaded.
- Conversation history stores plain-text message bodies, sender/recipients, subject, dates, message IDs, classification
  and the engine's explanation; HTML markup is stripped.
- Attention flags for unclear/unconfirmed/stranger/unreadable replies and demands (ID, details, form, link, refusal).
- Mark as reviewed; link to requests/campaigns.
- Manual pasted-reply flow through the same engine classifier for replies the mailbox sync missed.
- Message deduplication per account and Message-ID; the engine also tracks read message IDs.

## Requests, follow-ups and deadlines

- Request list per profile with real engine states, filters, expandable subject/body/history and campaign link.
- Follow-up check (`tracker.chase`) writes reminders for overdue requests and reports complaint routes.
- Review queued follow-ups (subject/body) before sending; send them from the profile's assigned mailbox.
- Worker generates follow-ups periodically; automatic follow-up sending is an explicit opt-in, off by default.
- First letters are never auto-sent by the worker.
- Independent removal verification with a note for requests the broker claims removed/opted out; unverify available.
- Deadlines and overdue follow-ups shown on the dashboard and request list.
- **Form problem** action (`broken`, `details`, `retry`) and **ID demand** action (`noid`) run the engine's own
  `tracker.form_problem` / `tracker.form_demands_id` flows from the Requests page, including engine-drafted answers.
- **Check form** action reads the broker's form page through the engine's SSRF-hardened reader and stores the required
  fields with the request; the last check is shown in the request detail.

## Phone carriers

- Carrier list for the profile's jurisdiction, with covered brands, privacy email/form, data-download link and the
  steps only the account owner can perform.
- Mark a carrier as yours with an optional phone number; the engine prepares its letter or form sheet. Remove a carrier
  to stop new writing; already-sent requests continue.
- Carrier drafts appear in Requests and can be sent from the profile's mailbox without creating a campaign.

## Dashboard and history

- Counts: brokers identified, requests generated, sent, pending, broker-confirmed removals, independently verified,
  failed deliveries, responses needing attention; plus opt-out and refusal breakdowns.
- Explicit pipeline view: generated → sent → response received → removal accepted → independently verified.
- Recent requests, upcoming follow-ups, attention items, recent activity, profiles overview, unread notifications.
- Onboarding card with three setup steps.
- Searchable/filterable audit log recording profile/campaign/request creation and changes, sends, received replies,
  follow-ups, verifications, account connection changes and settings updates.
- Activity export (CSV/JSON) and full account export (JSON).

## Automation, notifications and UI

- Celery + Redis worker/beat; configurable sync interval, follow-up generation, auto-send follow-ups, notifications.
- In-app notifications with unread count in the top bar, list page, mark-read and mark-all-read.
- No-Redis `python -m app.worker.run_once` for local development.
- Next.js/React/TypeScript/Tailwind UI with shadcn-style components, Lucide icons, local fonts, responsive sidebar,
  dark/light themes, loading skeletons, empty states, error states, confirmation dialogs.
- Docker Compose stack with separate frontend, backend, worker, PostgreSQL and Redis services, persistent volumes,
  health checks and environment-based configuration; Alembic migrations.
- Single-container AIO image and Unraid template (frontend, backend, scheduler, SQLite and `/data` volume) for
  single-user NAS deployments, plus a GitHub Actions workflow that publishes the AIO, backend and frontend images to
  GHCR on `main` and version tags.

## Tests

- 40 backend tests covering auth/CSRF/session security, profile isolation and deletion, broker filters/capabilities,
  campaign preview/edit/remove/cancel/duplicate prevention, form sheets, mocked Gmail send/reply workflow, spoofed
  sender handling, attention classification, manual reply paste, token encryption/refresh, follow-up generation and
  review/send, worker automation opt-in, OAuth start/callback and browser binding, redrafting, export and account
  deletion, state import, form-problem/ID-wall/check-form actions, carrier opt-in and single-request send.
- Playwright browser E2E suite (`frontend/e2e`) covering first-run setup, profile creation, state import, carrier
  selection, form-problem/ID-demand actions and campaign preview creation against an isolated SQLite backend.
- Optional staging test (`backend/tests/staging`, marker `staging`) that talks to a real IMAP/SMTP provider when
  `STAGING_*` credentials are supplied; skipped otherwise. See [STAGING_TESTS.md](STAGING_TESTS.md).
- Original engine suite (518 tests) remains green.
