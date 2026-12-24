# All-in-one image (Unraid-friendly)

The repository also ships a single-container image for setups where running five Compose services is inconvenient,
especially on Unraid. It contains:

- the Next.js frontend on port `3000`;
- the FastAPI backend on internal port `8000`;
- the background scheduler that runs mailbox sync, follow-ups and session cleanup;
- a SQLite database at `/data/privacy_manager.db`;
- the profile engine data and encryption key under `/data`.

No PostgreSQL container, Redis container or worker container is needed. The image is built for `linux/amd64`.

## Pull and run

The image is published by GitHub Actions on pushes to `main`:

```sh
docker run -d \
  --name privacy-manager-aio \
  --restart unless-stopped \
  -p 3000:3000 \
  -v /mnt/user/appdata/privacy-manager-aio:/data \
  -e PUBLIC_BASE_URL=http://nas.local:3000 \
  -e COOKIE_SECURE=false \
  ghcr.io/luriot/privacy-manager-aio:latest
```

Then open `http://nas.local:3000` and create the administrator account.

Behind HTTPS (for example an Nginx Proxy Manager or SWAG reverse proxy), set the public origin and secure cookies:

```sh
-e PUBLIC_BASE_URL=https://privacy.example.com -e COOKIE_SECURE=true
```

Only port `3000` is exposed. The backend listens on `127.0.0.1:8000` inside the container and the Next.js proxy forwards
`/api` to it, so there is no second port to publish.

## Unraid template

The ready-made template is [unraid/privacy-manager-aio.xml](../unraid/privacy-manager-aio.xml).

On Unraid, place it in `/boot/config/plugins/dockerMan/templates-user/` then open **Docker → Add Container** and pick
**PrivacyManager-AIO**, or create one container manually with the same port, volume and variables.

Only two values usually need editing:

| Variable | Value |
| --- | --- |
| `PUBLIC_BASE_URL` | The browser origin, e.g. `http://nas.local:3000` or `https://privacy.example.com` |
| `COOKIE_SECURE` | `true` behind HTTPS, `false` for plain HTTP on the LAN |

Everything else has a safe default. `ENCRYPTION_KEY` is optional: when empty, one is generated once at
`/data/.encryption_key`. The volume must be writable by UID `10001`. On Unraid:

```sh
mkdir -p /mnt/user/appdata/privacy-manager-aio
chown -R 10001:10001 /mnt/user/appdata/privacy-manager-aio
```

OAuth variables (`GMAIL_CLIENT_ID/SECRET`, `MICROSOFT_CLIENT_ID/SECRET/TENANT`) remain optional and are in the template's
advanced fields. Redirect URIs are still:

```text
<PUBLIC_BASE_URL>/api/email-accounts/oauth/gmail/callback
<PUBLIC_BASE_URL>/api/email-accounts/oauth/graph/callback
```

## GHCR visibility

The workflow publishes `ghcr.io/luriot/privacy-manager-aio:latest`. If the package is still private, either make it
public in GitHub **Packages → privacy-manager-aio → Package settings → Change visibility**, or authenticate Unraid to
`ghcr.io` with a GitHub username and a PAT that has `read:packages`.

## Build locally

Without a published image:

```sh
docker build -f aio/Dockerfile -t privacy-manager-aio:local .
docker run --rm -p 3000:3000 -v /mnt/user/appdata/privacy-manager-aio:/data \
  -e PUBLIC_BASE_URL=http://nas.local:3000 privacy-manager-aio:local
```

## Limitations

This mode uses SQLite and an in-process periodic scheduler instead of PostgreSQL/Celery/Redis. It is intended for a
single user or a small household on one NAS. For multi-user deployments, backups by hot-copying the database, or the
original worker stack, use [docker-compose.yml](../docker-compose.yml) with PostgreSQL and Redis. Backup the whole
`/data` folder (database, profiles and encryption key) together; without the encryption key, saved mailbox credentials
cannot be read.
