# Security and privacy

Privacy Manager handles sensitive personal data, email contents and mailbox credentials. This document describes what
is stored, how it is protected, and what you must do when operating it.

The original engine's own analysis is preserved at [UPSTREAM_SECURITY.md](UPSTREAM_SECURITY.md) and
[security-analysis.md](security-analysis.md).

## What is stored and where

| Data | Location | Protection |
| --- | --- | --- |
| User email, display name, Argon2id password hash | PostgreSQL `users` | Password never stored in clear |
| Sessions | PostgreSQL `sessions` | Only SHA-256 of the random token; CSRF token per session |
| OAuth state (PKCE verifier, provider) | PostgreSQL `oauth_states` | Random, 10-minute expiry, single use |
| Profiles (name, emails, phone numbers, aliases, address, extra fields) | PostgreSQL `profiles` | App-level authorization per user; plaintext at rest |
| Campaigns and request previews | PostgreSQL `campaigns`, `campaign_items` | Plaintext at rest |
| Message copies (plain text, headers summary) | PostgreSQL `email_messages` | Plaintext at rest; HTML stripped |
| Verification notes and audit history | PostgreSQL | No secrets or letter bodies in audit entries |
| OAuth access/refresh tokens, IMAP/SMTP passwords | `email_accounts.credentials_encrypted` | Fernet (AES-128-CBC + HMAC-SHA256) |
| Engine state, drafts, generated pages, `mail.json` | `DATA_DIR/profiles/profile-<id>/` | Directory mode 0700; files owned by app user; no secrets in `mail.json` |
| Encryption key | `ENCRYPTION_KEY` or `DATA_DIR/.encryption_key` (0600) | Not stored in the database |

**Not stored:** plaintext OAuth tokens, credentials in `mail.json`, telemetry, analytics, external AI calls, browser
local storage of personal data (the UI keeps only a transient skipped-broker banner in `sessionStorage`).

Database encryption at rest is not performed by the application. Use encrypted disks/volumes for the PostgreSQL volume
and `backend_data` in production.

## Authentication and sessions

- First-run setup creates the first administrator; further setup is refused. `ALLOW_REGISTRATION=false` by default.
- Passwords require at least 12 characters, are hashed with Argon2id, and are limited to 128 characters.
- Session tokens are 256-bit random values in `pm_session` (`HttpOnly`, `SameSite=Lax`, `Secure` when
  `COOKIE_SECURE=true`). Only their SHA-256 hash is stored.
- Login attempts are throttled in-process by client address (10 attempts per 5 minutes by default); attempts are
  reserved before password verification so a concurrent burst cannot bypass the limit. Unknown email and wrong
  password both run Argon2 and return identical errors.
- Password change requires the current password and revokes every other session of that user.
- CSRF: every mutating API call requires `X-CSRF-Token` matching the token stored with the session. The token is also
  in a readable `pm_csrf` cookie so the same-origin frontend can attach it. Cross-site forms cannot read it.
- OAuth callbacks are unauthenticated by design but require a valid single-use `state` bound to the initiating browser
  by an HttpOnly nonce cookie and expire after 10 minutes; PKCE (`S256`) is used for both providers.

## Authorization and profile isolation

- Every profile, campaign, email account, message and verification endpoint checks `user_id` ownership. Another user's
  resource returns 404.
- Each profile has its own engine folder under `DATA_DIR/profiles/profile-<id>`, with private permissions enforced by
  the original engine's `storage.private_folder`. Profile A's letters/drafts/replies are never available to profile B.
- Engine operations hold a process lock and the engine's own file lock; state changes and saves are serialized.
- Deleting a profile deletes its engine folder and cascade-deletes its campaigns, messages and verifications.
- Deleting the account (Settings → Delete everything) requires the password and typing `DELETE`. It removes all
  database rows listed above, all engine folders, sessions and audit entries, and attempts Google token revocation for
  Gmail accounts. Microsoft grants may also need to be removed in the Microsoft account's “Apps & services” page.

## Credential handling

- OAuth tokens and mail passwords are encrypted with Fernet before leaving the request; the API never returns
  `credentials_encrypted` or any token/password field. Account responses include only metadata and
  `has_credentials`.
- Tokens are refreshed server-side with the user's own OAuth application credentials (`GMAIL_CLIENT_ID/SECRET`,
  `MICROSOFT_CLIENT_ID/SECRET/TENANT`). No credentials are hardcoded in the repository.
- During an engine send or sync, the adapter writes a secret-free `mail.json` and passes the short-lived access token or
  password through the process environment, restoring the previous environment afterwards. Credentials are not put on
  command lines or in rendered pages.
- SMTP/IMAP hosts are validated at account creation (syntax and literal local/private addresses) and resolved again
  immediately before each engine connection. Loopback, private, link-local and other non-global destinations are
  rejected unless the operator explicitly lists the hostname in `MAIL_ALLOWED_HOSTS` (for a local mail bridge).
- Gmail OAuth requests only `gmail.send` and `gmail.readonly`. Microsoft Graph requests `offline_access User.Read
  Mail.Send Mail.Read`. No unrestricted mailbox APIs are requested.
- The worker and backend use the same `ENCRYPTION_KEY`; changing it makes old credentials unreadable. Reconnect accounts
  after a key rotation. If no key is configured, a key file is generated once in the persistent data volume; a lost
  volume means reconnecting accounts.

## OAuth verification and public distribution

Self-hosters normally create their own OAuth applications and use them privately, which avoids publishing an app. If
you distribute this application publicly with your own OAuth client:

- Google classifies `gmail.readonly` as a **restricted** scope and `gmail.send` as **sensitive**. An external app
  published to users needs OAuth app verification, a privacy policy, domain verification, and a security assessment
  (for restricted scopes). While the app is in “Testing”, refresh tokens for external users expire after 7 days, and
  only explicitly listed test users can authorize it. Use an Internal app for a Google Workspace organization where
  appropriate.
- You must not request broader scopes than the application needs or use the data for anything other than processing
  the user's own privacy requests.
- Microsoft app registrations should limit supported account types and delegated permissions to `User.Read`,
  `Mail.Send`, `Mail.Read`, `offline_access`; tenant policy may require administrator consent.

Details and step-by-step instructions are in [OAUTH_SETUP.md](OAUTH_SETUP.md).

## Server hardening

- Run the stack behind HTTPS (reverse proxy). Set `PUBLIC_BASE_URL` to the public origin and `COOKIE_SECURE=true`.
- The bundled Compose file binds the backend port to `127.0.0.1` and publishes only the frontend. Do not expose
  PostgreSQL or Redis publicly.
- Security headers: API responses set `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cache-Control: no-store`, and HSTS when `COOKIE_SECURE=true`.
  The Next.js app sets the same baseline headers.
- Logs: Uvicorn access logging is disabled in the container (`--no-access-log`); application request logs contain only
  method, path, status and duration — no query strings, bodies, addresses or tokens. Exceptions from the engine are
  mapped to user-safe messages; unexpected exceptions return a generic 500.
- Email content is parsed into plain text, markup stripped, stored capped at 200k characters, and rendered inside a
  `<pre>` text node. No remote images, scripts or links are auto-opened. The engine never clicks broker links.
- The frontend has no third-party scripts, analytics, external fonts or image beacons. Fonts are bundled packages.
- `DATA_DIR/profiles` uses 0700 directories; the encryption key file is created with 0600. The container runs as an
  unprivileged user (uid 10001).

## Backups

Back up **both** volumes plus the key:

1. `postgres_data` (database: accounts, profiles, campaigns, messages, audit).
2. `backend_data` (engine state, drafts, outbox, pages, generated key file if not set in env).
3. `ENCRYPTION_KEY` (environment or key file), stored separately from the backup.

Backups contain personal data and message contents. Encrypt them and restrict access. A backup without the data
volume loses drafts/outbox history; one without the database loses accounts/campaign links; one without the key forces
reconnecting mailboxes. After restoring, run `alembic upgrade head`.

## Handling a suspected compromise

1. Stop the stack; revoke the Gmail app grant / Microsoft consent and rotate mail app passwords.
2. Rotate `POSTGRES_PASSWORD`, `ENCRYPTION_KEY` (and reconnect mailboxes), and any OAuth client secrets.
3. Change the application password (or reset the database account) — sessions are revoked on password change.
4. Review Activity/audit logs for unexpected sends; check the mailbox's Sent folder. The engine's “A sent email is not
   a deletion” rule also means a compromised session could have sent real letters — treat affected brokers accordingly.
5. Restore from a known-good backup if data integrity is in doubt.

## Reporting

For the original engine's disclosure process see [UPSTREAM_SECURITY.md](UPSTREAM_SECURITY.md). For this application,
open a private report to the maintainer of your deployment; do not include personal data or live tokens in reports.
