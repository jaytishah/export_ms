# Jahaaz: architecture

Status: **Stage 0 approved (24-11-2026).** Product name **Jahaaz** (D-34). "EximOS" and "ExportOS" below refer to the source blueprints, not to this product.
Companion docs: [DATA_MODEL.md](DATA_MODEL.md) · [FEATURE_COVERAGE.md](FEATURE_COVERAGE.md) · [DECISIONS.md](DECISIONS.md)

This document describes how the system is built: the processes, the module boundaries, how data stays isolated and correct, and how documents, deadlines, money, integrations and AI work. It doesn't restate the feature list. That is in FEATURE_COVERAGE, mapped to stages.

---

## 1. Shape of the system

One NestJS **modular monolith**, run as two processes from the same code, plus a Next.js web app. Postgres holds all business state. Redis carries jobs only, never state.

```mermaid
flowchart LR
  subgraph Users
    U1[Exporter staff<br/>browser / PWA]
    U2[Partners: buyer, CHA,<br/>forwarder, supplier]
    U3[Public API / webhooks]
  end
  subgraph App["Jahaaz"]
    WEB[web<br/>Next.js App Router]
    API[api<br/>NestJS HTTP]
    WRK[worker<br/>NestJS, same code:<br/>outbox relay, job processors,<br/>clock sweeper, PDF, OCR, AI]
    PG[(PostgreSQL<br/>RLS, pg_trgm, job queue)]
    FS[(Local files or private S3 bucket)]
    MAIL[Local mail capture or SMTP]
  end
  subgraph Ext["External: always behind adapters"]
    GOV[GSP/IRP, ICEGATE, DGFT]
    BANK[Banks, payments]
    MSG[WhatsApp BSP, email, SMS, telephony]
    LOG[Carriers, couriers]
    ACC[Tally, Zoho, ERPNext]
    LLM[LLM provider]
    MKT[Shopify, Amazon, Flipkart, Meesho]
  end
  U1 --> WEB --> API
  U2 --> WEB
  U3 --> API
  API --> PG
  API --> FS
  API --> MAIL
  WRK --> PG
  WRK --> FS
  WRK --> MAIL
  WRK -.->|adapters| Ext
  API -.->|rare sync adapter calls| Ext
```

| Process | Entry point | Does | Doesn't |
|---|---|---|---|
| `web` | `apps/web` | UI. Proxies `/api/*` to `api` so the session cookie stays first-party. | Business logic. Calculators run here only to preview; the server recomputes. |
| `api` | `apps/api/src/main.ts` | HTTP `/v1`, auth, validation, commands in one DB transaction, writes to the outbox. | Slow work: PDF, OCR, sends, external calls. These go to jobs. |
| `worker` | `apps/api/src/worker.ts` | Outbox relay, PostgreSQL job processors, clock sweeper, PDF render, OCR, AI runs, sends, imports. | Serve HTTP. |

## 2. Repository layout

```
apps/
  web/                    Next.js (App Router), Tailwind, shadcn/Radix, TanStack Table/Query, RHF + Zod
  api/
    src/main.ts           HTTP bootstrap
    src/worker.ts         worker bootstrap (same modules, processors enabled)
    src/core/             tenancy, auth, rbac, audit, outbox, jobs, clocks, files, numbering, rules, search
    src/modules/<domain>/ one folder per domain module (see §4)
    src/adapters/<cap>/   integration adapters: one interface per capability, mock + file + live impls
    db/migrations/        drizzle-kit SQL + hand-written SQL (RLS, triggers, constraints)
    db/seed/              reference data + demo tenant (SHP-001)
packages/
  shared/
    src/schemas/          Zod schemas = API contracts (shared by web and api)
    src/calc/             pure calculators (costing, Incoterm, CBM, weights, GST, landed cost,
                          incentives, FX revaluation): decimal.js, no I/O
    src/enums/            states, document types, permissions
docs/                     ARCHITECTURE, DATA_MODEL, FEATURE_COVERAGE, DECISIONS
e2e/                      Playwright stage-gate tests
docker-compose.yml
```

Calculators live in `packages/shared/calc`, so the costing grid recomputes live in the browser and the server runs **the same function** authoritatively. There is one implementation of every formula, unit-tested once.

## 3. Request lifecycle (every command)

```
HTTP → AuthGuard (session cookie or API key) → TenantContext (tenant, entity, actor)
     → PermissionGuard (@Can('quote.approve') + record scope)
     → Zod validation (schemas from packages/shared)
     → db.tx(async tx => {
          SET LOCAL app.tenant_id = …; SET LOCAL app.actor_id = …; SET LOCAL app.request_id = …
          service command: state-machine guard → write rows (version check) → outbox.add(event)
        })                          ← audit rows written by DB trigger inside the same tx
     → 200 { id, state, version, warnings[] }
```

- **Server is authoritative.** The frontend validates only to help the user.
- **Optimistic concurrency.** Every mutable row has `version`. Updates use `WHERE version = :expected`. A mismatch returns 409 with the current record.
- **Idempotency.** Financial and document commands and all external-facing POSTs accept an `Idempotency-Key`. The response is stored in `idempotency_key(tenant_id, key)` and replayed on retry.
- **Errors** follow one format: `{ code, message, fields?, correlationId }`.

## 4. Domain modules and boundaries

The 9 domains in the feature map become NestJS modules. Each module **owns its tables** (one Postgres schema per domain) and exposes two things:

1. a **query service** (typed, read-only) that other modules may call in-process, and
2. **events** (`domain.entity.verb.v1`) published through the outbox.

A module never writes another module's tables. Cross-module side effects travel by event. An ESLint `no-restricted-imports` rule blocks `modules/a/**` from importing `modules/b/**` except `modules/b/public.ts`.

| Module (PG schema) | Owns | Key events emitted | Stage |
|---|---|---|---|
| `core` (`core`) | tenant, entity, user, membership, role, session, audit, outbox, job, clock, file, numbering, rule store, custom fields, search doc, notification, import job, comment, task, approval | `clock.state_changed`, `approval.decided` | 1 |
| `masters` (`mdm`) | buyer, supplier/partner, product, HS, UOM, packaging, port, carrier, container type, bank, currency + FX rate, terms, quality spec, certificate/licence (exporter-held) | `buyer.updated`, `product.updated`, `fx.rate_published` | 1 |
| `sales` (`sales`) | lead, opportunity, pipeline, activity, cost sheet, quotation, sample, price list | `lead.created`, `quote.sent`, `quote.accepted` | 2 (growth parts 6) |
| `orders` (`ord`) | PI, sales order, contract, amendment, payment milestones, PR, RFQ, PO, GRN, vendor invoice match, import/BoE, landed cost, domestic trade | `order.confirmed`, `order.amended`, `po.approved`, `grn.posted` | 2–3 |
| `inventory` (`inv`) | warehouse/bin, stock ledger, reservation, batch/serial, BOM, work order, QC, packing, package, load plan | `stock.moved`, `packing.locked` | 3 (basic packing 2) |
| `docs` (`doc`) | template + version, document, revision (snapshot), staleness, validator findings, checklist, compliance: GST docs, SB, COO, licences, sanctions screening, compliance cases | `document.issued`, `document.stale`, `checklist.blocked` | 2, 4 |
| `logistics` (`lgx`) | shipment, shipment line, booking, container/seal, milestone, freight RFQ/bid/award, rate card, transport, POD, freight charges | `shipment.milestone_recorded`, `shipment.leo_granted` | 2 (shell), 4 |
| `finance` (`fin`) | account, journal, AR/AP, receipt/allocation, bank statement, FX revaluation, forward, LC, export finance, remittance/realisation, EDPMS/eBRC, incentive entitlement/claim, scrip, AA/EPCG ledger | `payment.received`, `realisation.matched`, `journal.posted` | 5 |
| `comms` (`com`) | conversation, message, mailbox, case, work item, commitment, contact (marketing), consent/suppression, campaign, sequence, form/funnel | `message.received`, `case.created` | 6 |
| `intel` (`ai`) | agent, agent run/step, tool call, approval proposal, KB source, embedding, eval, workflow definition/run, report definition | `agent.proposal_created` | 6 |
| `portal` (`ptl`) | partner invite, share grant, portal session, marketplace connection, API key, webhook subscription/delivery, plan/subscription/usage | `webhook.delivered` | 7 |

Each module folder has the same internal shape: `*.controller.ts` (HTTP), `*.service.ts` (commands), `*.query.ts` (public reads), `*.schema.ts` (Drizzle tables), `*.events.ts`, `*.spec.ts`. There are no repository classes, base services or generic CRUD frameworks. Shared list behaviour (filter, sort, paginate, saved views, CSV export) is one helper in `core`.

## 5. Multi-tenancy and isolation (brief rule 6)

Hierarchy: **Tenant → Legal entity (IEC/PAN) → GST registration/branch → Location → User membership.** A group with 3 IECs is one tenant with 3 entities.

Isolation has three independent layers:

1. **RLS.** Every tenant table has `tenant_id uuid NOT NULL`. RLS is `ENABLE`d and `FORCE`d, with policy `tenant_id = current_setting('app.tenant_id')::uuid` (USING and WITH CHECK). The app connects as `app_user`, which has **no BYPASSRLS**. Migrations run as a separate owner role.
2. **ORM filter.** Every query helper adds `tenant_id = ctx.tenantId`. This is defence in depth, and it makes queries index-friendly.
3. **Non-DB surfaces.** Job payloads carry `tenantId`, and processors open the same scoped transaction. Storage keys are `t/{tenantId}/…`, and a signed URL is issued only after an RLS-scoped lookup of the `file` row. Search, AI retrieval and pgvector tables use the same RLS. Webhooks and exports are scoped the same way.

**Global reference data** (HS codes, regulatory rates, sanctions lists, ports, currencies, container types) lives in the same tables with `tenant_id IS NULL`. The policy for those tables is `tenant_id IS NULL OR tenant_id = current`. Tenants read global rows and their own, and write only their own. A tenant row overrides a global row for the same key and effective date.

**Isolation tests (Stage 1 gate, kept forever):**

- *Catalogue test:* enumerates every table in every app schema from `information_schema`. It asserts each has `tenant_id`, `relrowsecurity` and `relforcerowsecurity`, except an explicit allowlist of global tables. A new table without RLS fails CI.
- *Data test:* seeds tenants A and B with one row in every table. Under A's session it asserts that SELECT returns no B rows, that UPDATE/DELETE of B rows affects 0 rows, and that INSERT with B's `tenant_id` fails.
- *Surface tests:* the API list/get/search/export endpoints, a signed-URL request, a job run, and (from Stage 6) AI retrieval. All are tried as A against B's IDs, and all must return 404 or empty.

## 6. Identity, RBAC and partner access

- **Auth:** email + password (argon2id), mandatory TOTP MFA for admin and finance roles, optional for others. Recovery codes, server-side sessions (hashed token, idle and absolute expiry, revocation list), and login rate limiting. Partners get magic-link sign-in from Stage 7. SSO (OIDC/SAML) arrives in Stage 7 behind an `IdentityProvider` adapter.
- **Membership:** a user can belong to several tenants (consultants, agencies). The session carries the active tenant and entity.
- **Permissions** are strings `module.action` (`quote.approve`, `journal.post`, `document.issue`, `export.csv`). Roles are named sets. The ExportOS role templates are seeded: Owner, Tenant Admin, Sales Manager, Sales Exec, Documentation, Purchase, Production, Warehouse, Logistics, Accounts, Compliance, Auditor, plus partner roles.
- **Scopes** narrow access per role: `all | entity:[…] | branch:[…] | team | own`. They are enforced in the query helper, not in controllers.
- **Field masking:** each role lists masked fields (cost price, margin, supplier rate, bank account). The response serializer replaces them with `null` plus `masked: [...]`. Exports apply the same rule.
- **Approvals:** the rule `{subject, condition (amount/margin/risk/entity), approvers (sequential|parallel|any-of), delegation, expiry}` produces an approval request bound to a **record version**. Any later edit supersedes it and requires re-approval (ExportOS button contract, EmailOS approval model).
- **Partners** (buyer, CHA, forwarder, supplier) hold `share_grant(subject_type, subject_id, permissions, expires_at)`. They have no global search and no list beyond their grants. Grants can be revoked instantly.

## 7. Data conventions

Full detail is in DATA_MODEL §1. In short:

- IDs are **UUID v7**. Human numbers come from a separate number series.
- **Money:** `numeric(18,4)` plus a currency code. FC amounts also store `rate`, `rate_type` and `inr_amount`. TypeScript uses `decimal.js` and money is a string on the wire. **A JS `number` never holds money.** A Zod `Money` type rejects numbers, and an ESLint rule bans `parseFloat` and `Number(` in `calc/` and finance code.
- Quantities are `numeric(18,6)` plus a UOM. Conversions are stored at transaction time and never recomputed.
- Time is stored as UTC `timestamptz`, along with the source time zone where business rules need it (cut-offs, SLAs). Display: `24 Nov 2026`, `24-11-2026` in compact grids, Indian digit grouping (lakh/crore) with a toggle.
- Masters are soft-deleted. Transactions are cancelled or amended, never deleted.

## 8. Events, outbox and jobs

- `outbox_event(id, tenant_id, type, version, aggregate_type, aggregate_id, payload, occurred_at, actor, correlation_id)` is written in the **same transaction** as the change.
- The **relay** claims events with `FOR UPDATE SKIP LOCKED`, writes one `background_job` per subscriber and marks the event dispatched in the same transaction. The API also writes jobs in the originating request transaction.
- **Worker claims** lock a ready job with `FOR UPDATE SKIP LOCKED` until completion. A disconnected worker releases the claim so the job can resume. Consumers and import row updates run with tenant RLS.
- **Consumers are idempotent.** The first action inside the consumer transaction is an insert into `processed_event(consumer, event_id)`, which has a unique key. A duplicate delivery is a no-op.
- **Retries** use exponential backoff and stop after N attempts. The job then goes to `dead_letter` (payload, error, attempts) with an admin screen to inspect, replay or discard it. This covers "failed-job review" in the feature map.
- **Job progress:** `job_run(id, kind, status, progress, result, error)` is visible to users for imports, bulk PDF, campaigns and agent runs. Jobs can be cancelled.

## 9. Clock engine (brief rule 4)

Every deadline is a row in `clock`:

```
clock(subject_type, subject_id, kind, rule_id, owner_id, starts_at, due_at,
      warn_at[], status RUNNING|WARNING|CRITICAL|BREACHED|MET|PAUSED|WAIVED,
      next_action text, escalation jsonb [{after, notify_role|user}], next_check_at, calendar_id)
```

- **Created by events.** For example, `shipment.leo_granted` creates the FEMA realisation clock. `lc.received` creates the latest-shipment, presentation and expiry clocks. `licence.created` creates the expiry clock. `case.created` creates the SLA clocks.
- **Swept** by a repeatable job every minute: `WHERE next_check_at <= now()`. On a state change it writes a `clock_event`, a notification, a task for the next action, and escalation steps.
- **Met** by events (`realisation.matched` meets the realisation clock). **Paused or waived** only by a permissioned, reasoned and audited command.
- **Business calendars** (working hours, holidays, time zone) apply to SLA clocks. Regulatory clocks count calendar days unless their rule says otherwise.
- The Compliance Radar (Stage 4) is a query over `clock`.

## 10. Effective-dated regulatory configuration (brief rule 3)

One table serves all rule kinds:

```
rule(kind, key, value jsonb, valid_from, valid_to, jurisdiction, source_ref,
     verified_by, verified_at, is_sample, tenant_id NULL=global)
```

| kind | key example | value example |
|---|---|---|
| `gst_rate` | `HSN:6907` | `{ "rate": "18" }` |
| `rodtep_rate` | `ITCHS:69072100` | `{ "rate_pct": "…", "cap_per_uqc": "…", "uqc": "SQM" }` |
| `drawback_rate` | `DBK:6907xx` | `{ "rate_pct": "…", "cap_per_unit": "…" }` |
| `fema_realisation` | `goods` | `{ "months": 15, "advance_window_years": 3 }` |
| `lc_presentation_default` | `ucp600` | `{ "days": 21 }` |
| `lut_renewal` | `annual` | `{ "due": "03-31", "warn_days": [30, 15, 7] }` |
| `customs_fx` | `USD` | `{ "export_rate": "…" }` |
| `sanctions_list` | `OFAC_SDN` | `{ "version": "…", "file_id": "…" }` |

- `rules.resolve(kind, key, asOf)` returns the row valid on `asOf`, preferring the tenant override.
- Every computed record stores the **`rule_id` it used**. Historical records keep their rule even after new rates are published.
- Seed rows are `is_sample = true` (D-30). Any screen or document that used a sample rule shows a **"SAMPLE — verify before go-live"** badge, and generated PDFs carry a DRAFT watermark while any input rule is a sample.

## 11. Document engine (brief rules 1 and 2)

**Single source of truth.** The **Shipment** is the root aggregate for export documents (EximOS §5-E). It links order lines, packages, parties, LC terms, tax treatment and logistics. The quote, PI and order are roots for pre-shipment documents.

The first workflow issues commercial invoices and packing lists. The worker binds both to the accepted quotation revision, the order and the current shipment packing version. The shipment version drives the out-of-sync notice and packing diff on the enquiry page. The two PDFs, their hashes and both snapshots commit in one PostgreSQL transaction. The design below covers later template editing and validation as well.

```mermaid
flowchart LR
  SRC[Source records<br/>order, packing, shipment,<br/>buyer, LC, rules] --> B[Binder<br/>per doc type<br/>build snapshot]
  B --> SNAP[(Snapshot JSON<br/>Zod-typed + source_versions)]
  SNAP --> V[Validator<br/>DV rules across docs]
  SNAP --> R[Renderer<br/>Handlebars → HTML → Playwright PDF]
  R --> REV[(document_revision<br/>immutable when issued)]
  SRC -->|outbox entity.updated| ST[Staleness consumer]
  ST -->|compares source_versions| FLAG[document_stale flag + diff]
```

- **Binder:** one pure function per document type, `bind(rootId) → Snapshot`. It reads only through module query services and **never takes typed-in values for linked data**. The only fields typed directly are document-specific ones, such as a declaration's signatory or remarks.
- **Snapshot:** a JSON object validated by the document type's Zod schema. It records `source_versions: { "ord.sales_order:…": 7, "inv.package:…": 3, … }` and the `rule_id`s used.
- **Revision lifecycle:** Draft → Generated → Reviewed → Approved → Issued (Sent/Filed) → Superseded/Cancelled (ExportOS states). Drafts can be regenerated. Issuing freezes the revision: a DB trigger rejects any UPDATE on an issued `document_revision` row, and the PDF is stored with its SHA-256.
- **Staleness:** when an `*.updated` event arrives for any entity in an issued revision's `source_versions`, a consumer inserts `document_stale(revision_id, cause_event_id)`. The revision row itself is not touched. The UI shows "Out of sync" and a **field-level diff** between the frozen snapshot and a fresh bind. Re-issuing creates revision n+1 and supersedes n.
- **Templates:** HTML + Handlebars with **whitelisted helpers only** (format money/date/qty, amount in words, conditional blocks, repeat tables, QR). There is no arbitrary code. Templates are versioned, and a revision records its `template_version_id`. Buyer-specific layouts are template variants selected by rule.
- **Idempotent generation:** the job key is `(document_id, snapshot_hash, template_version_id)`. A duplicate request returns the existing output (BR-09).
- **Cross-document validator:** a deterministic rule set (ids `DV-001…` from EximOS §6.3), for example Σ invoice qty = Σ packing qty, BL gross = PL gross ± 0.5%, and HS consistent across CI, SB and COO. Findings have severity Blocking/Warning/Info, a field pointer and an optional fix applied **at the source record**. Blocking findings stop `issue` and the `DOCS_READY` milestone. An override needs a permission and a reason (BR-20).
- **Numbering:** `number_series(entity_id, doc_type, fy, prefix, next, padding, suffix)` is incremented with `UPDATE … RETURNING` inside the issuing transaction, so there are no gaps or duplicates under concurrency (BR-01). Example format: `EXP/GJ/26-27/0042`.

## 12. Calculators

Pure functions in `packages/shared/calc`, each with golden-value unit tests (quality bar):

| Calculator | Inputs → outputs | Golden cases from |
|---|---|---|
| `costing` | cost components per line, qty, FX + buffer % → cost build-up, price at target margin, margin vs floor | SHP-001 cost sheet |
| `incoterm` | price at term A + freight, insurance, local charges → price at term B (EXW↔FCA↔FOB↔CFR↔CIF↔CPT↔CIP↔DAP↔DPU↔DDP); responsibility matrix per Incoterms 2020 | hand-worked |
| `valueEngine` | invoice lines, header freight/insurance, allocation mode, terms, rate → per-line freight, insurance, FOB INR | ERPNext T1 (+ F-03 regression) |
| `packing` | qty, pack config (net/gross/tare/dims) → packages, net, gross, CBM; container loadability by payload and volume | Shipzy rule 2, SHP-001 |
| `landedCost` | charges + basis (value/qty/weight/volume) → per-line allocation, remainder to largest line | BlueLink 9.4 |
| `gst` | supplier state, place of supply, tax treatment (EXPWP/EXPWOP/SEZ/deemed/domestic), rate → CGST/SGST/IGST | hand-worked |
| `incentives` | SB line FOB INR, qty, rule (rate, cap/unit) → entitlement, effective rate | ERPNext T2, T3 |
| `fx` | open FC balances, rates → revaluation, realised and unrealised gain/loss; forward booking rate, utilisation, cancellation P/L | ERPNext T10–T12 (+ F-04 regression) |

**Rounding:** `ROUND_HALF_UP` at currency precision, applied **once per line, then summed**. The rounding policy is part of each calculator's contract and covered by tests.

## 13. Ledger (brief rule 7)

- `journal(id, entity_id, date, source_type, source_id, reversal_of, posted_by)` plus `journal_line(account_id, debit, credit, currency, fc_amount, rate, rate_type, cost_centre, party)`.
- **Balanced at the database:** a deferred constraint trigger checks `Σdebit = Σcredit` per journal at commit, in INR, plus FC per currency where lines share a currency. A unit test posts an unbalanced journal and expects a rollback.
- **Posting rules** are declarative templates per event (invoice issued, GRN, vendor bill matched, receipt allocated, incentive accrued, claim settled, forward cancelled, PCFC drawn, revaluation). They come from ERPNext 14.2 and BlueLink 9.3. Each template has a test that posts it and asserts the balance.
- **No edits:** corrections are reversal journals that reference the original (BR-25).
- A **nightly integrity job** compares sub-ledger totals (AR, AP, inventory, incentive receivable) to their GL control accounts and opens an exception on any difference (BlueLink 9.4).

## 14. Integrations: adapters with offline fallbacks (brief rule 8)

One TypeScript interface per **capability**. Each capability has at least two implementations: a `Mock` (deterministic, used in dev, tests and demo) and a `File` (assisted manual exchange). A `Live` implementation is added when credentials exist. The tenant's connector config picks the implementation. The **whole system runs end to end with Mock/File only.**

| Capability | Mock behaviour | File fallback | Live (later) | Stage |
|---|---|---|---|---|
| `EInvoice` (IRN/QR) + `EWayBill` | deterministic fake IRN + signed-QR payload | NIC JSON download for the offline utility; upload ack | GSP (e.g. ClearTax, Masters India, IRIS) | 4 |
| `GstReturns` | — | GSTR-1/3B JSON workings | GSP | 5 |
| `Icegate` (SB/LEO/EGM/refund status) | scripted status progression | SB PDF upload + OCR, CSV | official channels where available | 4 |
| `Dgft` (IEC, eBRC, COO data) | fixtures | eBRC CSV import, COO data export | DGFT APIs | 4–5 |
| `BankStatement` / `Remittance` | generated statement | MT940 / CAMT.053 / CSV import | bank API | 5 |
| `Carrier` / `Courier` tracking | scripted milestones for SHP-001 | manual milestone entry | DCSA / aggregator / courier APIs | 4 |
| `Sanctions` | bundled sample list | OFAC/UN/EU/UK file import job | provider API | 4 |
| `OCR` | fixture extraction for sample PDFs | — | PDF text layer + LLM vision extraction | 4 |
| `Email` (send/receive) | Mailpit / in-memory | — | SMTP/IMAP, Gmail, Graph | 1 (send), 6 |
| `WhatsApp`, `Sms`, `Telephony` | in-memory provider with delivery callbacks | — | Meta Cloud API via BSP, DLT gateway, Exotel/Twilio | 6 |
| `LeadSource` (forms, IndiaMART, Meta/Google/LinkedIn) | fixtures | CSV mapping import | vendor webhooks/APIs | 6 |
| `ModelGateway` (AI) | scripted responses (tests, evals) | — | provider API, model per task as config | 6 |
| `Accounting` (Tally/Zoho/ERPNext) | — | Tally XML / CSV voucher export | Tally HTTP 9000 / REST | 5 (Tally export), 7 (Zoho, ERPNext) |
| `Marketplace`, `Payments/Billing`, `ESign`, `IdentityProvider` | in-memory | CSV | vendor APIs | 7 |

Every adapter call goes through one gateway wrapper that provides timeout, retry with backoff, a circuit breaker, redacted logging, a `connector_call` log row, and idempotency keys. Inbound webhooks are HMAC-verified and deduplicated by provider event ID (BR-28). The **connector health console** (Stage 4) reads `connector_call`.

## 15. AI runtime and governance (brief rule 5)

AI is a module, not a back door. Agents run with **the invoking user's permissions** (or a service principal with an explicit role for scheduled agents) through the same guards and RLS.

```
trigger (event | schedule | user) → retrieval (tenant RLS, pgvector + FTS) → plan + policy check
 → proposal (typed tool call) → [approval gate] → idempotent execution via normal service command
 → audit (actor_type = agent) + trace → eval/feedback
```

- **Tools** are typed, allowlisted, and scoped `read | draft | execute`. There is no raw-SQL tool. A write tool **creates a proposal row**, never a direct write, unless the tenant has allowlisted that specific low-risk action. Ledger postings, government filings and external buyer messages are **never** allowlistable (brief rule 5).
- **Every run is logged** in `agent_run` / `agent_step`: trigger, model + prompt version, retrieved source IDs, tool calls, proposals, approvals, tokens, cost, latency and outcome.
- **Controls:** per-tenant and per-agent budget (tokens or credits), timeout, max steps, concurrency, and a **kill switch** (tenant-wide and per agent) checked before every step.
- **Untrusted input:** imported email, PDF and web text is data. It is wrapped and labelled in prompts and can never grant a tool permission.
- **Evals:** golden sets per agent (OCR field accuracy, validator recall, injection, permission bypass, duplicate action) run against the `ModelGateway` mock in CI and against the live model on demand.
- AI-generated content is marked in the UI (violet, D-11) and carries its run ID.

## 16. Cross-cutting platform services (Stage 1)

| Service | Implementation |
|---|---|
| **Audit** (brief rule 9) | One generic PL/pgSQL trigger on every business table writes `audit_log(tenant_id, actor_type, actor_id, entity, entity_id, action, before, after, at, request_id)` from `app.*` settings. The table is append-only (D-24). Record timelines read from it. |
| **Files** | MinIO private bucket, keys `t/{tenant}/{yyyy}/{uuid}`. `file` row holds mime, size, sha256 and scan status. Signed URLs expire in 5 minutes. Type, size and magic-byte checks are enforced. Retention and legal-hold flags are in place (enforcement in Stage 7). |
| **Search** | `search_doc(tenant_id, entity_type, entity_id, title, subtitle, tsv, owner_id, entity_scope)` is upserted in the same transaction as the write (D-39). The ⌘K palette queries it with the permission and scope filter. `pg_trgm` handles fuzzy names. |
| **Notifications** | `notification` rows are pushed over SSE, with an email digest through the `Email` adapter. Users can set preferences and snooze. |
| **Custom fields** | `custom_field_def(entity_type, key, type, options, required, visible_if)`, with values in each extensible table's `custom jsonb`. The runtime builds a Zod schema from the definitions. Expression indexes are added on request. |
| **Imports** | `import_job` + `import_row`: upload → map → preview (create/update/reject counts) → commit (idempotent per row) → rollback. Rollback deletes rows the job created that are still at `version = 1`. Changed rows are reported, not deleted. |
| **Numbering** | See §11. |
| **Comments, tasks, attachments** | Polymorphic `(subject_type, subject_id)` tables in `core`, used by every record page. |
| **Feature flags** | `feature_flag(key, tenant_id NULL, enabled)`, read through a cached helper. Plans and entitlements in Stage 7 build on it. |

## 17. Frontend

- **Shell:** permission-filtered left navigation grouped by the **9 feature-map domains**, with pinned and recent items. The header has the tenant/entity switcher, FY selector, ⌘K palette, notifications, AI entry (Stage 6) and profile. The home page is a role dashboard: owner, sales, export ops, finance, warehouse, QC and compliance, each filled in as its stage lands.
- **Standard patterns:** one component per pattern, reused everywhere:
  - `DataTable` (TanStack, virtualised; filters, saved views, column picker, bulk actions, CSV export, keyboard navigation)
  - `RecordPage` (status header + `StageProgress` + next-best-action buttons from the state machine; tabs Overview/Details/Documents/Timeline/Related; right rail with clocks, checklist, linked records)
  - `RecordForm` (RHF + Zod, grouped and conditional sections, draft autosave, dirty-state guard)
  - `DocPreview` (version, revision history, diff, stale banner)
  - `Kanban` (server-validated drag)
  - `ApprovalBar`, `ClockBadge`, `MoneyInput`/`MoneyDisplay` (FC and INR side by side, with rate and rate source on hover), `HSCodePicker`, `PartyPicker` (risk badge), `DiffViewer`, `EmptyState`.
- **Next best action:** the server returns `allowedTransitions[]` and `nextActions[]` with every record. Buttons render from these, so the UI never guesses workflow state.
- **Design tokens** (ExportOS, D-11): navy `#10243A` structure, teal `#00A6A6` primary, lime `#B7F34A` used rarely, violet for AI. Inter with tabular numerals, 13 px grid text, 4 px spacing grid, borders rather than shadows. Status colours: Draft grey, Review amber, Approved blue, Submitted teal, Blocked red, Complete green, Cancelled muted. Statuses always pair colour with a text label.
- **Accessibility:** WCAG 2.1 AA, meaning visible focus, ARIA on grids, keyboard support for every action, error summaries and reduced motion. Each stage's e2e includes an axe check.
- **Locale:** `en-IN` formatting, `Asia/Kolkata` default, buyer time zone shown next to meeting times.

## 18. Testing and quality gates

| Layer | Tool | Scope |
|---|---|---|
| Unit | Vitest | every calculator (golden values), state machines, posting templates, validator rules, permission resolver |
| Integration | Vitest + compose Postgres | services against a real DB with RLS: isolation suite (§5), ledger balance, numbering concurrency, outbox idempotency, snapshot immutability |
| E2E | Playwright | one spec per stage exit gate (below), plus axe checks |

Each stage's exit gate is an e2e spec in `e2e/stage-N.spec.ts`, run against the SHP-001 demo tenant:

| Stage | Gate spec asserts |
|---|---|
| 1 | Login with MFA → create and edit masters → audit shows before/after. The tenant isolation suite passes. |
| 2 | **Golden path:** enquiry → cost sheet → quote (approve, send, accept) → PI → order → shipment shell + packing → commercial invoice + packing list PDFs issued. Then edit the carton weight: the documents show stale, revision 2 issues with a diff, and revision 1 is unchanged. |
| 3 | PO → GRN (batch) → work order consumes batch → finished lot → QC pass → packed cartons. Trace runs backward and forward. |
| 4 | SHP-001 on the control tower with milestones. A CHA checklist with a planted HS/qty mismatch is **blocked**. Fixing it unblocks DOCS_READY. |
| 5 | Every posting in the SHP-001 lifecycle balances. Invoice → receipts (advance + CAD) → realisation clock MET → RoDTEP entitlement → claim settled reconcile to the expected figures. |
| 6 | A campaign send skips an opted-out contact. A buyer reply stops the sequence. Each agent's write appears as a proposal, needs approval, and is traced. The kill switch halts a run. |
| 7 | A partner (CHA) logs in, sees only SHP-001, and uploads a checklist. API docs are served. A webhook is delivered and replayed. |

`FEATURE_COVERAGE.md` changes from Planned to Built only when the feature has a passing test or a recorded demo step (brief quality bar).

## 19. Observability and operations (local scope)

- Structured JSON logs (pino) with `correlationId`, `tenantId` and `actor` on every line. Secrets and PII fields are redacted.
- A `/metrics` Prometheus endpoint (HTTP RED, queue depth, job failures, outbox lag, connector error rate). OpenTelemetry tracing is wired but exports only when configured.
- `/health` and `/ready` per process.
- Out of local scope, recorded as deferred: backups/PITR, restore drills, DR, India-region hosting, WAF, SIEM (D-32).

## 20. Security summary

Tenant isolation (§5) · argon2id + TOTP · server sessions with revocation · RBAC + scopes + field masking (§6) · parameterised queries only (Drizzle; no string-built SQL, avoiding ERPNext F-01) · Zod at every trust boundary · CSRF protection via SameSite=strict cookie + origin check · signed expiring file URLs · connector secrets encrypted with an app key (KMS in production) · HMAC webhooks · rate limits per IP, user and API key · upload checks · append-only audit · AI guardrails (§15) · consent and suppression checks before any external send (Stage 6).

## 21. Prerequisites and setup

The native setup uses Node.js 22+, npm and PostgreSQL 15+. For the setup SQL, service commands and demo accounts, see [README.md](../README.md). Docker Compose runs the same app with SeaweedFS and Mailpit.

## 22. Stage 0 review outcomes (24-11-2026)

1. **Finance system of record:** the native ledger is the books of record. A one-way Tally voucher export ships in Stage 5; Zoho and ERPNext follow in Stage 7 (D-33).
2. **Docker:** being installed (Docker Desktop + WSL 2).
3. **Regulatory seed values:** approved as labelled samples (D-30). Verification remains a go-live checklist item.
4. **Name:** **Jahaaz** (D-34). The name lives in one config constant.
