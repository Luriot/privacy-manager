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
- OAuth authorization-code + PKCE flows for Gmail and Microsoft Graph, single-use state bound to the user.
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

## Tests

- 25 backend tests covering auth/CSRF/session security, profile isolation and deletion, broker filters/capabilities,
  campaign preview/edit/remove/cancel/duplicate prevention, form sheets, mocked Gmail send/reply workflow, spoofed
  sender handling, attention classification, manual reply paste, token encryption/refresh, follow-up generation and
  review/send, worker automation opt-in, OAuth start/callback (mocked exchange), redrafting, export and account deletion.
- Original engine suite (518 tests) remains green.
