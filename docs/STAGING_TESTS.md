# Staging real-provider test

The normal test suite uses mocks and never talks to a real mailbox. The opt-in staging test exercises a real
IMAP/SMTP provider through the application's account creation and sync path.

It is marked `staging` and skipped unless these variables are set:

| Variable | Required | Default |
| --- | --- | --- |
| `STAGING_MAIL_EMAIL` | yes | — |
| `STAGING_MAIL_PASSWORD` | yes | — |
| `STAGING_IMAP_HOST` | yes | — |
| `STAGING_SMTP_HOST` | yes | — |
| `STAGING_IMAP_PORT` | no | `993` |
| `STAGING_IMAP_SECURITY` | no | `ssl` |
| `STAGING_SMTP_PORT` | no | `587` |
| `STAGING_SMTP_SECURITY` | no | `starttls` |

Use a dedicated staging mailbox with an app password and IMAP/SMTP enabled. The test:

1. signs up a temporary local user in an isolated SQLite database;
2. creates an encrypted email account through `POST /api/email-accounts` using the staging account settings;
3. creates a profile assigned to it and calls `POST /api/email-accounts/{id}/sync`, which logs into the real IMAP
   mailbox through the engine adapter;
4. logs into the real SMTP server with TLS and calls `NOOP`;
5. never creates or sends a broker removal request.

Run it with:

```sh
cd backend
../.venv/bin/pytest -q tests/staging -m staging
```

Without the environment variables it reports one skipped test. Do not use a personal primary mailbox here; use a
staging account and revoke its app password when finished. The test is not part of the default CI workflow because
provider credentials are not stored in the repository.
