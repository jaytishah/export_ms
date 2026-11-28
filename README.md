# Jahaaz

Export management system for Indian exporters: enquiry to realisation, with compliance, finance and a growth engine on one record.

Status: **Stage 1 (Foundation) complete.** Plan and scope: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/DATA_MODEL.md](docs/DATA_MODEL.md) · [docs/FEATURE_COVERAGE.md](docs/FEATURE_COVERAGE.md) · [docs/DECISIONS.md](docs/DECISIONS.md)

## Run it

Needs Docker Desktop.

```
docker compose up --build
```

Then open **http://localhost:3100**. The `seed` service migrates the database and loads demo data the first time (it is idempotent).

| Sign in as | Email | Password | Second factor |
|---|---|---|---|
| Owner (all permissions, MFA) | `owner@demo.jahaaz.local` | `Demo@12345!` | TOTP secret `JBSWY3DPEHPK3PXP`: add it to an authenticator app |
| Sales executive (own buyers only) | `sales@demo.jahaaz.local` | `Demo@12345!` | none |

These are fictitious local demo credentials. Every company, identifier and regulatory rate in the seed is a **sample** and is labelled "verify before go-live".

Other local services: Mailpit (outgoing email) at http://localhost:8025, Postgres on port **5433**, S3 (SeaweedFS) on 9000, Redis on 6379.

## Develop without rebuilding images

```
npm install
docker compose up -d postgres redis s3 mailpit
npm run build:shared
npm run db:migrate && npm run db:seed      # after `npm run build -w @jahaaz/api`
npm run dev:api        # API on :4000
npm run dev:worker     # outbox relay, jobs, deadline sweeper
npm run dev:web        # web on :3100
```

## Tests

```
npm test               # shared unit tests + API tests (fresh jahaaz_test database each run)
npm run e2e            # Playwright stage gate; needs the stack running on :3100
```

Stage 1 gates:
- **Tenant isolation** (`apps/api/test/isolation.spec.ts`): every table has forced RLS; tenant A cannot read, change or insert tenant B rows in any table; every API surface returns 404 or empty for B's ids.
- **Master CRUD with audit** (`apps/api/test/masters.spec.ts`, `e2e/stage-1.spec.ts`): create, edit, archive and restore leave an attributed before/after trail that cannot be edited.

## Layout

```
apps/api        NestJS modular monolith (HTTP + worker entry points), Drizzle, migrations, seed, tests
apps/web        Next.js App Router UI
packages/shared Zod contracts, master registry, permissions, decimal money helpers
e2e             Playwright stage-gate specs
docs            Architecture, data model, feature coverage, decisions
```
