# Privacy Manager

Self-hosted dashboard for getting your data removed from data brokers. It keeps the original
[`f*ck_data_brokers`](docs/UPSTREAM_README.md) engine — legal letters, broker registry, deadlines and deterministic reply
reader — behind a modern web UI. Profiles, letters, replies and credentials stay on your server; no SaaS, paid API or AI
service is required.

> MIT license. Engine and broker data from [gary23w/f-ck_data_brokers](https://github.com/gary23w/f-ck_data_brokers);
> original README preserved at [docs/UPSTREAM_README.md](docs/UPSTREAM_README.md), policy at [policy.md](policy.md).

## Quick start

Requires Docker Engine with Compose.

```sh
cp .env.example .env
# Set POSTGRES_PASSWORD (e.g. `openssl rand -hex 24`) and review PUBLIC_BASE_URL.
# Behind HTTPS set COOKIE_SECURE=true and PUBLIC_BASE_URL=https://your.domain
docker compose up -d
```

Open **http://localhost:3000** and create the administrator account. The backend runs Alembic migrations on start.
Only the frontend is published by default; the backend port is bound to localhost.

### Unraid / all-in-one

If you do not want to manage five containers, one container is enough:
`ghcr.io/luriot/privacy-manager-aio:latest`. Use the ready-made
[Unraid template](unraid/privacy-manager-aio.xml), publish port `3000`, mount one volume on `/data`, and set
`PUBLIC_BASE_URL` (plus `COOKIE_SECURE=true` behind HTTPS). SQLite, the scheduler, the backend and the frontend are
inside that single image. Full details: [docs/AIO.md](docs/AIO.md).

## What you get

- Dashboard separating generated, sent, broker-confirmed and independently verified removals; a sent email is never shown as a deletion.
- Isolated profiles, searchable broker catalog, batch campaigns with editable previews, duplicate prevention and form sheets.
- Gmail/Microsoft OAuth and IMAP/SMTP accounts, inbox sync, deterministic reply classification, follow-ups and notifications.
- Form problem / ID-demand / form-check tools, phone-carrier opt-ins, and import of an existing Python engine `state.json`.
- Audit history, CSV/JSON export, full account export/deletion, dark/light responsive UI.

See [docs/FEATURES.md](docs/FEATURES.md) and [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## Email accounts

Connect Gmail or Outlook with your own OAuth app, or any IMAP/SMTP mailbox with an app password. OAuth setup, scopes and
redirect URIs are in [docs/OAUTH_SETUP.md](docs/OAUTH_SETUP.md). Local/private mail hosts are blocked by default; set
`MAIL_ALLOWED_HOSTS` to explicitly allow your own bridge.

## Local development

```sh
python3 -m venv .venv
.venv/bin/pip install -e .
.venv/bin/pip install -r backend/requirements-dev.txt
cd backend
DATABASE_URL=sqlite:///./data/privacy_manager.db DATA_DIR=./data ../.venv/bin/alembic upgrade head
../.venv/bin/uvicorn app.main:app --reload --no-access-log --port 8000
```

Tests and frontend:

```sh
cd backend && ../.venv/bin/pytest -q tests
cd frontend && npm install && npm run dev   # or NODE_ENV=production npm run build
# from the repository root:
.venv/bin/python -m unittest               # original engine
```

Browser E2E (starts an isolated SQLite backend and Next.js dev server): `cd frontend && npx playwright install chromium && npm run test:e2e`.
Real-provider staging test (skipped unless `STAGING_*` credentials are set; see [docs/STAGING_TESTS.md](docs/STAGING_TESTS.md)):
`cd backend && ../.venv/bin/pytest -q tests/staging -m staging`.

Worker without Docker (needs Redis): `cd backend && ../.venv/bin/celery -A app.worker.celery_app worker -B --loglevel=INFO`,
or run the jobs once with `../.venv/bin/python -m app.worker.run_once`.

## Configuration

Environment-based; see [.env.example](.env.example).

The all-in-one image only needs `PUBLIC_BASE_URL` and `COOKIE_SECURE` (see [docs/AIO.md](docs/AIO.md)); the other
variables below apply to the Compose stack, optional OAuth, or both.

| Variable | Default | Purpose |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | required in Compose | Database password |
| `PUBLIC_BASE_URL` | `http://localhost:3000` | Public frontend origin for OAuth redirects |
| `COOKIE_SECURE` | `false` | Set `true` behind HTTPS |
| `ENCRYPTION_KEY` | generated in data volume | Fernet key for stored credentials |
| `ALLOW_REGISTRATION` | `false` | Allow extra local accounts after the first |
| `MAIL_ALLOWED_HOSTS` | empty | Explicitly allow local/private SMTP/IMAP hosts |
| `GMAIL_CLIENT_ID/SECRET` | empty | Enables Gmail OAuth |
| `MICROSOFT_CLIENT_ID/SECRET/TENANT` | empty / `common` | Enables Microsoft Graph OAuth |

## Data and security

The database stores accounts, profiles, campaigns, message copies, notifications, audit logs and encrypted credentials.
Each profile's engine state, drafts and pages live under `DATA_DIR/profiles/profile-<id>`. OAuth tokens and mail passwords
are encrypted with Fernet and never returned by the API. Export or delete everything from Settings; back up the
PostgreSQL volume, the backend data volume and the encryption key separately. Details: [docs/SECURITY.md](docs/SECURITY.md).

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — engine audit, application architecture, data flow.
- [docs/SECURITY.md](docs/SECURITY.md) — auth, CSRF, encryption, deletion, backups, OAuth verification.
- [docs/AIO.md](docs/AIO.md) — single-container image and Unraid template.
- [docs/OAUTH_SETUP.md](docs/OAUTH_SETUP.md) — Google and Microsoft OAuth setup.
- [docs/FEATURES.md](docs/FEATURES.md) — implemented features.
- [docs/LIMITATIONS.md](docs/LIMITATIONS.md) — known limitations.
- [docs/UPSTREAM_README.md](docs/UPSTREAM_README.md) — original engine documentation.

## Where it works

Pick where you live in setup. The letter quotes the local law and the tool tracks the complaint route. Places marked
**privacy policy** use a general request while local rights are still being checked.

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

Jurisdiction notes and sources are in [docs/UPSTREAM_README.md](docs/UPSTREAM_README.md).

## A note on honesty

The engine reports “they say deleted”, never “deleted”, and never sends your street address, birthday or ID, clicks a
broker's link or solves a CAPTCHA. A dashboard badge is only as strong as the evidence under it.
