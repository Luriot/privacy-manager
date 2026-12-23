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
- `docker compose config` validates with Docker Compose v5.8.1 (`POSTGRES_PASSWORD` supplied).
- A headless Chromium walkthrough of the built app covered first-run setup, profile creation, IMAP account
  connection and assignment, broker search/detail, campaign preview and edit, pasted reply classification,
  independent verification, inbox, activity, settings, dark mode and the mobile navigation drawer. No page errors
  occurred (the only console entry was the expected 401 from the pre-login session probe).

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

## Where it works

Pick where you live in setup. The tool uses that choice to select local brokers and the wording of your request. Places marked **privacy policy** let you reach those brokers with a general request while local rights and complaint routes are still being checked.

| You live in | The letter quotes | Who takes complaints |
|---|---|---|
| California | California Consumer Privacy Act | California Privacy Protection Agency |
| New Jersey | New Jersey Data Privacy Act | New Jersey Division of Consumer Affairs |
| Virginia | Virginia Consumer Data Protection Act | Virginia Attorney General |
| Minnesota | Minnesota Consumer Data Privacy Act | Minnesota Attorney General |
| Nebraska | Nebraska Data Privacy Act | Nebraska Attorney General |
| New Hampshire | RSA 507-H, Expectation of Privacy | New Hampshire Attorney General |
| Oregon | Oregon Consumer Privacy Act | Oregon Department of Justice |
| Delaware | Delaware Personal Data Privacy Act | Delaware Department of Justice |
| Montana | Montana Consumer Data Privacy Act | Montana Office of Consumer Protection |
| Iowa | Iowa Code chapter 715D | Iowa Attorney General |
| Texas | Texas Business and Commerce Code chapter 541 | Texas Attorney General |
| Utah | Utah Consumer Privacy Act | Utah Division of Consumer Protection |
| Indiana | Indiana Code article 24-15, Consumer Data Protection | Indiana Attorney General |
| Kentucky | KRS 367.3611 to 367.3629 | Kentucky Attorney General |
| Maryland | Maryland Online Data Privacy Act | Maryland Attorney General's Consumer Protection Division |
| Rhode Island | Rhode Island Data Transparency and Privacy Protection Act | Rhode Island Attorney General |
| Colorado | Colorado Privacy Act | Colorado Attorney General |
| Connecticut | Connecticut Data Privacy Act | Connecticut Attorney General |
| Tennessee | Tennessee Information Protection Act | Tennessee Attorney General |
| Another US state | Your state's privacy law | Your state attorney general |
| Canada, outside Quebec | PIPEDA | Office of the Privacy Commissioner of Canada |
| Quebec | Law 25 | Commission d'accès à l'information |
| European Union, Norway, Iceland or Liechtenstein | GDPR, Articles 17, 19 and 21 | Your national data protection authority |
| Spain | GDPR, Articles 17, 19 and 21, with [Ley Orgánica 3/2018](https://www.boe.es/eli/es/lo/2018/12/05/3) | [Agencia Española de Protección de Datos (AEPD)](https://www.aepd.es/preguntas-frecuentes/13-reclamaciones-ante-aepd-y-ante-otros-organismos-competentes/FAQ-1303-puedo-interponer-una-reclamacion-respecto-al-ejercicio-de-los-derechos-de-proteccion-de-datos) |
| Austria | GDPR, Articles 17, 19 and 21 | [Österreichische Datenschutzbehörde (DSB)](https://dsb.gv.at/eingabe-an-die-dsb/beschwerde) |
| United Kingdom | UK GDPR, Articles 17, 19 and 21 | Information Commission's Office (ICO) |
| Brazil | LGPD, Article 18 | ANPD |
| Australia | Privacy Act 1988, Australian Privacy Principles 7 and 11 | Office of the Australian Information Commissioner |
| New Zealand | Privacy Act 2020, information privacy principles 3A, 6, 9, 10 and 11 | Office of the Privacy Commissioner |
| Switzerland | Federal Act on Data Protection, Articles 25, 30 and 32 | Federal Data Protection and Information Commissioner |
| Mexico | LFPDPPP, Articles 7 and 24 | Secretaría Anticorrupción y Buen Gobierno |
| South Africa | POPIA, sections 11 and 24 | Information Regulator |
| Japan | Act on the Protection of Personal Information, Articles 27 and 35 | Personal Information Protection Commission |
| Chile | Law 19.628, Articles 3, 4 and 12 | A civil court (Chile's data protection agency starts in October 2027) |
| Argentina | Law 25,326, Articles 16 and 27 | Agencia de Acceso a la Información Pública |
| Colombia | Law 1581 of 2012, Articles 8 and 15 | Superintendencia de Industria y Comercio |
| Ecuador | Organic Law on Personal Data Protection, Articles 15 and 16 | Superintendencia de Protección de Datos Personales |
| Peru | Law 29733 and its Regulation, Article 26.5 | Autoridad Nacional de Protección de Datos Personales |
| Uruguay | Law 18,331, Articles 15 and 21 | Unidad Reguladora y de Control de Datos Personales |
| Israel | Protection of Privacy Law, sections 13 and 17F | Privacy Protection Authority |
| India | Your broker's privacy policy until 13 May 2027, then the DPDP Act where it applies | The company's grievance officer first, then the Data Protection Board of India for covered grievances from that date |
| Nepal | The broker's own privacy policy | No route configured in this tool |
| Bhutan | The broker's own privacy policy | No route configured in this tool |
| Türkiye | [Law No. 6698](https://www.kvkk.gov.tr/Icerik/6649/Personal-Data-Protection-Law), Articles 7, 11 and 13 | Personal Data Protection Board |
| South Korea | [Personal Information Protection Act](https://elaw.klri.re.kr/eng_mobile/viewer.do?hseq=62389&key=15&type=sogan), Articles 35, 36 and 37 | KISA Privacy Call Center |
| Singapore | [Personal Data Protection Act 2012](https://sso.agc.gov.sg/Act/PDPA2012?WholeDoc=1), sections 16 and 25 | Personal Data Protection Commission |
| Mainland China | [Personal Information Protection Law](https://www.cac.gov.cn/2021-08/20/c_1631050028355286.htm), Articles 15, 24, 27, 44, 47 and 50 | The authority responsible for the processing under Article 65 |
| Macao | [Law 8/2005](https://www.al.gov.mo/file/colect/col_lei-08/po/3a.htm), Articles 11 and 12 | [Personal Data Protection Bureau](https://www.dspdp.gov.mo/en/complaints.html) |
| Hong Kong | [Personal Data (Privacy) Ordinance](https://www.pcpd.org.hk/english/resources_centre/publications/files/GN_DM_e.pdf), sections 35G and 35L | Privacy Commissioner for Personal Data |
| Taiwan | [Personal Data Protection Act](https://law.pdpc.gov.tw/EngLawContent.aspx?id=5&lan=E), Articles 3, 11, 13 and 20 | The authority responsible for the broker's industry |
| Philippines | Data Privacy Act of 2012, section 16(e) | National Privacy Commission |
| Albania | [Law No. 124/2024](https://www.idp.al/wp-content/uploads/2025/08/Eng-_Law-124_2024-_On-Personal-Data-Protection.pdf), Articles 15 and 19 | Commissioner for the Right to Information and Protection of Personal Data |
| Bosnia and Herzegovina | [Law on Personal Data Protection](https://www.azlp.ba/Gradani/default.aspx?id=4702&langTag=bs-BA&pageIndex=1&template_id=149), Articles 19 and 23 | Personal Data Protection Agency |
| Kosovo | [Law No. 06/L-082](https://gzk.rks-gov.net/ActDetail.aspx?ActID=18616&langid=2), Articles 16 and 21 | Information and Privacy Agency |
| Montenegro | [Law on Personal Data Protection](https://www.azlp.me/storage/docs/zajednicka/zakoni/Zakon%20o%20zastiti%20podataka%20o%20licnosti%20-2024.pdf), Articles 15 and 44 until [19 March 2027](https://www.sluzbenilist.me/propisi/398066), then a policy request pending review | Agency for Personal Data Protection and Free Access to Information |
| North Macedonia | [Law on Personal Data Protection](https://azlp.mk/kontrolori/chpp/), Article 96 | Personal Data Protection Agency |
| Serbia | [Law on Personal Data Protection](https://poverenik.rs/zastita-podataka/kako-da-ostvarite-svoja-prava/?script=lat), Articles 30 and 37 | Commissioner for Information of Public Importance and Personal Data Protection |
| Ukraine | [Law No. 2297-VI](https://www.ombudsman.gov.ua/uk/zahist-personalnih-danih-faq), Article 8 | Ukrainian Parliament Commissioner for Human Rights |
| Moldova | [Law No. 195/2024](https://www.caa.md/sites/default/files/users-media/media-13/Cadrul%20Normativ/Legi%20%C8%99i%20HGRM/09%20RO.pdf), Articles 17 and 21 | National Centre for Personal Data Protection |
| Costa Rica | [Law No. 8968](https://www.tse.go.cr/pdf/normativa/leydeprotecciondelapersona.pdf), Article 7 | PRODHAB |
| El Salvador | [Decree No. 144](https://ace.gob.sv/documentos/decretos/decreto_144_proteccion_datos.pdf), Articles 10 and 12 | Agencia de Ciberseguridad del Estado |
| Nicaragua | [Law No. 787](https://sajurin.enriquebolanos.org/docs/G-2012-03-29.pdf), Articles 25 and 26 | Dirección de Protección de Datos Personales under Article 48. Filing service unverified |
| Panama | [Law No. 81 of 2019](https://antai.gob.pa/wp-content/uploads/2019/09/Ley-81-de-2019-Proteccion-de-Datos-Personales.pdf), Article 15 | ANTAI |
| Dominican Republic | [Law No. 172-13](https://dgii.gov.do/transparencia/marcoLegal/Documents/Leyes/172-13.pdf), Article 71 | A court through a habeas data action |
| Jamaica | [Data Protection Act, 2020](https://icta.gov.jm/wp-content/uploads/2025/10/The-Data-Protection-Act-2020-No.-7-July-10-2020.pdf), section 10 | Office of the Information Commissioner |
| Barbados | [Data Protection Act, 2019-29](https://oag.gov.bb/attachments/Data%20Protection%20Act%2C%202019-29.pdf), section 17 | Data Protection Commissioner |
| The Bahamas | [Data Protection (Privacy of Personal Information) Act](https://cdn.bahamas.gov.bs/tenant/tenantministryoffinance/documents/All%20Documents/DataProtectionAct2003-20240425052359.pdf), section 11 | Data Protection Commissioner |
| Belize | The broker's own privacy policy | No route configured in this tool |
| Guatemala | The broker's own privacy policy | No route configured in this tool |
| Honduras | The broker's own privacy policy | No route configured in this tool |
| Trinidad and Tobago | The broker's own privacy policy | No route configured in this tool |
| Guyana | The broker's own privacy policy | No route configured in this tool |
| Suriname | The broker's own privacy policy | No route configured in this tool |
| Paraguay | Privacy policy until [Law 7593/2025](https://www.bacn.gov.py/leyes-paraguayas/12924/ley-n-7593-2025-de-proteccion-de-datos-personales-en-la-republica-del-paraguay) takes effect | National Data Protection Agency once the law applies |
| Anywhere else | The broker's own privacy policy | No route configured in this tool |

**In Paraguay?** [Dateas lists graduates in Paraguay](https://www.dateas.com/es/explore/titulacion-grado-posgrado-paraguay). Its [removal form](https://www.dateas.com/es/baja_datos) asks for the exact listing URL. Article 57 of [Law 7593/2025](https://www.bacn.gov.py/leyes-paraguayas/12924/ley-n-7593-2025-de-proteccion-de-datos-personales-en-la-republica-del-paraguay) sets a 24-month delay after [publication on 27 November 2025](https://www.vouga.com.py/wp-content/uploads/2025/11/PROTECCION-DE-DATOS-PERSONALES.pdf#page=7). From 27 November 2027, new requests invoke Articles 26, 30 and 31. If an answer is inadequate, Article 51 allows only fifteen business days from that answer to file a complaint. Keep a copy and proof that you sent the request.

**In Guyana?** The tool uses the broker’s privacy policy. [Act 18 of 2023](https://officialegazette.gov.gy/publications/8c58dcd0-d965-40bc-98dc-d0d965f0bce7) requires a commencement order. We have yet to verify one.

**In the EU, UK or Brazil?** Use `optout-all --preview` to see market-specific sources. For an EU profile, enter your country to include local directories. The ordinary broker list also includes US registrations whose coverage outside their state may be unknown.

**In India?** Choose India in setup. The tool asks for deletion and written confirmation now. From [13 May 2027](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2336151), new requests also invoke sections 11 and 12 of the [Digital Personal Data Protection Act](https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf) for data you previously consented to have processed. Processing outside India must be linked to offering goods or services to people in India. Some public data and other processing are exempt. The [Rules](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf) allow up to 90 days to answer a grievance. The tool's 30-day reminder is just a reminder.

**In Nepal?** Choose Nepal in setup. The tool asks for deletion under the broker's own privacy policy. The [Individual Privacy Act, 2075 (2018)](https://lawcommission.gov.np/content/12261/12261-the-privacy-act-2075/) and its Rules restrict the collection, use and disclosure of personal information and limit data collected with consent to the purpose it was collected for. The Act gives no general right to access or erase personal data, and Nepal has no data protection authority. Section 28's correction right applies only to information held by a public body, not a private company. Section 26 bars a company from using or giving out personal information it holds without consent, with exceptions such as information already published. The government prosecutes that offence, not you (section 29(3)); section 31 lets a person harmed by it ask the District Court for compensation. Ignoring or refusing a deletion request is not itself an offence under the Act. The Information Technology and Cyber Security Bill, 2082 lapsed in September 2025. The letter is a request, not a demand under a statutory erasure right. Add any Nepali broker with the `add` command.

**In Bhutan?** Choose Bhutan in setup. The tool asks for deletion under the broker's own privacy policy. Bhutan has no standalone data protection Act, general statutory right to erasure or data protection authority. Chapter 17 (sections 336–351) of the [Information, Communications and Media Act 2018](https://www.bicma.gov.bt/data/publications/act/BICM_Act_2018_English.pdf) requires an ICT or media facility or service provider and vendor to protect personal information, publish a privacy policy explaining how users can review, amend or remove their information, and use collected data only for its intended purpose; section 340 says information may be removed or withdrawn on the user's request. Chapter 21 (sections 384–386) requires a person to obtain written permission before collecting, collating or processing personal information unless the law permits or requires it, bars disclosure without written authorisation unless legally required or permitted, and requires obsolete data to be deleted or destroyed. Disclosing personal data without consent or against the Act is an offence, and a court can order compensation to the person harmed (section 391). The Act extends to Bhutan, and to offences committed abroad only where they involve a computer system or network located in Bhutan (sections 3 and 4), so it may not reach a foreign broker. The [National Data Governance Framework 2025](https://nsb.gov.bt/wp-content/uploads/2026/08/National-Data-Governance-Framework_2025-BHUTAN.pdf), in effect from 11 July 2025, directs the National Statistics Bureau to lead privacy and protection regulation, requires entities to apply minimum data safeguards while no national regulation is in place, and lists a Data Privacy and Protection Regulation or Guideline as a planned action. The letter is a request, not a demand under a general statutory erasure right. Add any Bhutanese broker with the `add` command.

**In Australia?** Australian law has no general right to have your data deleted yet. The letter uses what the law does give you: Australian Privacy Principle 7.6 lets you tell a company to stop sending you direct marketing, to stop using or disclosing your details to help others market to you, and to name where it got them; it must do so free and within a reasonable period, which the regulator generally treats as 30 days. The letter also withdraws your consent, and asks the broker to destroy or de-identify what it no longer needs, which APP 11.2 requires. Most businesses with turnover of $3 million or less are outside the Privacy Act, but not one that trades in personal information without consent (section 6D(4)). A company outside Australia is covered only if it carries on business in Australia (section 5B), and many brokers on the US registries do not; for those the letter is a request, not a demand. Add any Australian broker with the `add` command.

**In California?** Use the state's own free service too: [DROP](https://privacy.ca.gov/drop/). One request there reaches every broker registered in California, and they have to check it again at least every 45 days. This tool still covers brokers registered elsewhere, and it reads and answers what brokers write back.

**In Austria?** Choose Austria for the EU broker list and the English GDPR letter. The [DSB explains how to file a complaint in German](https://dsb.gv.at/eingabe-an-die-dsb/beschwerde). For personally addressed advertising mail, `more` explains who receives your details if you join the [WKO Robinsonliste](https://www.wko.at/robinsonliste).

**In Türkiye?** Choose Türkiye in setup. The letter asks the broker to erase or destroy your data under Articles 7 and 11 of [Law No. 6698 (KVKK)](https://www.kvkk.gov.tr/Icerik/6649/Personal-Data-Protection-Law). It also asks whether the broker processes your data and which third parties received it. The request is in Turkish and English.

Apply to the data controller first and keep proof of delivery. Under Article 13, the controller has at most **30 days** to respond. If it refuses or gives an inadequate answer within that time, [Article 14](https://www.kvkk.gov.tr/Icerik/6616/Right-to-Lodge-a-Complaint-with-the-Board-) gives you **30 days from learning of the answer** to complain to the Personal Data Protection Board. If the controller has not answered within 30 days, you can complain as soon as that period ends. In all cases you must file **no later than 60 days from the original application**. [A late reply does not restart the clock](https://www.kvkk.gov.tr/Icerik/5358/Kamuoyu-Duyurusu). The tool explains where to file. You must file the complaint yourself, so do not wait for reminders.

## A note on honesty

The original project is deliberately careful: it reports “they say deleted”, never “deleted”, and it never sends your
street address, birthday or ID, never clicks a broker's link and never solves a CAPTCHA. This application preserves
that behavior. A dashboard badge is only as strong as the evidence under it.
