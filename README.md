# Jahaaz

Export management system for Indian exporters: enquiry to realisation, with compliance, finance and a growth engine on one record.

**Stage 1 (Foundation) is complete.** The Stage 2 workflow is available under **Sales & growth → Enquiries**. Open an enquiry to price a quotation, record buyer acceptance, create the pro forma invoice and order, record packing, and issue the commercial invoice and packing list. Quotes choose LUT or IGST treatment, and every quote revision, the pro forma and each issued export document download as PDF. **Leads & pipeline** shows deals on a Kanban board over stages you configure.

[Deploy](docs/DEPLOY.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_MODEL.md) · [Feature coverage](docs/FEATURE_COVERAGE.md) · [Decisions](docs/DECISIONS.md)

## Run locally with PostgreSQL

Install Node.js 22 or later and PostgreSQL 15 or later. In PowerShell, run the setup script once with a PostgreSQL admin account. Use the full path to `psql.exe` if it is outside your `PATH`.

```powershell
psql -h 127.0.0.1 -U postgres -d postgres -v ON_ERROR_STOP=1 -f infra/local/setup.sql
npm install
npx playwright install --only-shell chromium
npm run build:shared
npm run build -w @jahaaz/api
npm run db:migrate
npm run db:seed
```

Start these commands in three terminals from the repository root.

```powershell
npm run dev:api         # port 4000
npm run dev:worker      # imports, deadline clocks and PDF generation
npm run dev:web         # port 3100
```

Both server processes default to PostgreSQL on `127.0.0.1:5432`. For a different port or login, set `DATABASE_URL` and `SYS_DATABASE_URL` in the terminals that run migrations, seed, API and worker. The setup script lists the local development roles and credentials.

PostgreSQL holds the background jobs. Uploaded files go to `.data/files`, and outgoing email is saved as `.eml` in `.data/mail`. `DATA_DIR` changes the root for both.

## Run with Docker Compose

```sh
docker compose up --build
```

The `seed` service applies migrations and loads demo data. Compose uses SeaweedFS at port 9000 and Mailpit at port 8025. Its PostgreSQL host port is 5433.

## Sign in

Open **http://localhost:3100**.

| Sign in as | Email | Password | Second factor |
|---|---|---|---|
| Owner (all permissions, MFA) | `owner@demo.jahaaz.local` | `Demo@12345!` | TOTP secret `JBSWY3DPEHPK3PXP`: add it to an authenticator app |
| Sales executive (own buyers only) | `sales@demo.jahaaz.local` | `Demo@12345!` | none |

These are fictitious local demo credentials. Every company, identifier and regulatory rate in the seed is a **sample** and is labelled "verify before go-live".

## Tests

```powershell
npm test               # Shared unit and API tests reset schemas in jahaaz_test
npm run e2e            # Playwright stage gate against the running stack on port 3100
```

Set `JAHAAZ_TEST_DB_PORT` before `npm test` when PostgreSQL uses a different port, such as `5433` under Compose. API tests store their files and email in `.data/test`.

Stage gates
- **Tenant isolation** (`apps/api/test/isolation.spec.ts`): every table has forced RLS; tenant A cannot read, change or insert tenant B rows in any table; every API surface returns 404 or empty for B's ids.
- **Master CRUD with audit** (`apps/api/test/masters.spec.ts`, `e2e/stage-1.spec.ts`): create, edit, archive and restore leave an attributed before/after trail that cannot be edited.
- **Sales to export documents** (`apps/api/test/trade.spec.ts`, `e2e/stage-2.spec.ts`) covers the enquiry to PDF workflow, including an audited packing change and new PDF revisions.

## Layout

```
apps/api        NestJS modular monolith (HTTP + worker entry points), Drizzle, migrations, seed, tests
apps/web        Next.js App Router UI
packages/shared Zod contracts, master registry, permissions, decimal money helpers
e2e             Playwright stage-gate specs
docs            Architecture, data model, feature coverage, decisions
```
