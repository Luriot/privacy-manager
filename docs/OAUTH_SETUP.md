# Email provider setup

Privacy Manager can send requests and read replies through:

- Gmail (Google OAuth 2.0)
- Microsoft Outlook / Microsoft 365 (Microsoft Graph OAuth 2.0)
- Any IMAP/SMTP mailbox (app password)

Credentials are bring-your-own: nothing is bundled and no external service is required to run the rest of the app.

Set `PUBLIC_BASE_URL` to the origin users open in the browser (for example `http://localhost:3000` locally or
`https://privacy.example.com` in production). OAuth redirect URIs below use that origin. They are routed through the
frontend's `/api` proxy to the backend.

## Gmail

1. Sign in to Google Cloud Console and create (or select) a project for your own use.
2. Enable **Gmail API** under *APIs & Services → Library*.
3. Configure the **OAuth consent screen**:
   - User type: *Internal* is simplest for a Google Workspace domain; *External* works for personal accounts.
   - Scopes: `https://www.googleapis.com/auth/gmail.send` and `https://www.googleapis.com/auth/gmail.readonly`.
     No broader scope is requested by this app.
   - While in *Testing*, add your own Google account under *Test users*.
4. Create credentials: *OAuth 2.0 Client ID → Web application*.
   - Authorized redirect URI: `<PUBLIC_BASE_URL>/api/email-accounts/oauth/gmail/callback`
     (for local use: `http://localhost:3000/api/email-accounts/oauth/gmail/callback`).
5. Set in `.env` / environment and restart the services:

   ```
   GMAIL_CLIENT_ID=...
   GMAIL_CLIENT_SECRET=...
   PUBLIC_BASE_URL=http://localhost:3000
   ```

6. In Privacy Manager: **Email accounts → Connect Gmail**, authorize, then choose the mailbox for a profile or
   campaign.

The sign-in uses the authorization-code flow with PKCE (`S256`) and `access_type=offline&prompt=consent`. The
application verifies the signed-in address, stores tokens encrypted, and refreshes them server-side.

### Google verification requirements for public distribution

- `gmail.readonly` is a **restricted** scope and `gmail.send` is **sensitive**. Publishing an external OAuth app to
  users requires Google verification; restricted scopes additionally require a security assessment, a privacy policy,
  homepage/domain verification, and an explanation of limited use. Review Google's current OAuth API verification and
  Limited Use requirements before distributing your own client.
- In Testing mode, external refresh tokens expire after 7 days and only listed test users can authorize. This is fine
  for a personal self-hosted instance but not for a multi-user public service.
- If you self-host for yourself, you can keep the app private/Testing and re-connect when needed, or use an Internal
  app in a Workspace organization.
- Never hardcode the client secret in the frontend. The app only reads it from server environment variables.

### Disconnecting

**Disconnect** deletes stored tokens and calls Google's revocation endpoint (`https://oauth2.googleapis.com/revoke`)
for the refresh/access token. You can also remove access at <https://myaccount.google.com/permissions>.

## Microsoft Outlook / Microsoft 365

1. In the Microsoft Entra admin center, open *App registrations → New registration*.
2. Supported account types: choose the one matching your mailbox (single tenant, work/school, or personal + work).
3. Add a **Web** redirect URI: `<PUBLIC_BASE_URL>/api/email-accounts/oauth/graph/callback`
   (local: `http://localhost:3000/api/email-accounts/oauth/graph/callback`).
4. Under *Certificates & secrets*, create a client secret.
5. Under *API permissions*, add delegated Microsoft Graph permissions:
   - `User.Read`
   - `Mail.Send`
   - `Mail.Read`
   - `offline_access` (Microsoft shows it under delegated permissions)
   Grant admin consent if your tenant requires it.
6. Set:

   ```
   MICROSOFT_CLIENT_ID=...
   MICROSOFT_CLIENT_SECRET=...
   MICROSOFT_TENANT=common          # or your tenant ID/domain
   PUBLIC_BASE_URL=http://localhost:3000
   ```

7. In Privacy Manager: **Email accounts → Connect Outlook**, sign in, authorize, then choose the mailbox.

Azure "personal Microsoft accounts" apps require the `/consumers` endpoint or `common` depending on the registration;
use the tenant that matches your app registration. The app reads `mail` or `userPrincipalName` from `/me` after sign-in.

Microsoft does not offer a simple universal token-revocation endpoint. Disconnecting removes local tokens; also remove
the app's consent from your Microsoft account's *Privacy → Apps and services* page if desired.

## Generic IMAP / SMTP

Use an **app password** (not your normal account password). In Privacy Manager choose **Connect IMAP / SMTP** and enter:

- email address, username (often the full address), app password
- SMTP host, port, encryption (`starttls` or `ssl`)
- IMAP host, port, encryption (`ssl` or `starttls`)

Connections require TLS and verify certificates against system trust. The password is encrypted at rest. Common
examples (check your provider's help pages for current settings):

| Provider | SMTP | IMAP |
| --- | --- | --- |
| Fastmail | `smtp.fastmail.com:465` SSL (or 587 STARTTLS) | `imap.fastmail.com:993` SSL |
| Yahoo | `smtp.mail.yahoo.com:465` SSL | `imap.mail.yahoo.com:993` SSL |
| iCloud | `smtp.mail.me.com:587` STARTTLS | `imap.mail.me.com:993` SSL |
| Proton Mail Bridge | `127.0.0.1:1025` STARTTLS | `127.0.0.1:1143` STARTTLS |
| Posteo | `posteo.de:465` SSL | `posteo.de:993` SSL |

Notes:

- Outlook.com / Hotmail / Live accounts use Microsoft sign-in; they do not accept SMTP passwords. Use the Outlook
  OAuth option.
- Proton Mail Bridge uses a local self-signed certificate. The original CLI supports `FDB_MAIL_CA_FILE`; the web app
  v1 validates with system trust only, so Bridge is not supported in the web UI yet.
- The original engine uses `FDB_IMAP_FOLDERS` for custom folders and also reads junk folders by default. The web UI
  uses the engine defaults (`INBOX` plus junk/spam); Gmail and Graph include all mail in `INBOX` and spam/junk.

## How sending and reading work

- A campaign chooses a sending mailbox. The engine sends the exact reviewed letter from that mailbox and records the
  Message-ID for reply matching.
- Inbox sync is read-only on the provider side: it searches headers since the first sent letter, downloads only
  messages that match a request, and lets the original engine decide whether a message is a genuine broker reply.
- A sent email is never treated as a removal. Only the engine's reply classification can mark a request
  `done`/`no_record` (a broker claim), and only you can mark it independently verified.

## Redirect URL summary

```
<PUBLIC_BASE_URL>/api/email-accounts/oauth/gmail/callback
<PUBLIC_BASE_URL>/api/email-accounts/oauth/graph/callback
```

Both URLs must be registered exactly in the provider's OAuth application. The frontend proxies them to the backend
without changing the path.
