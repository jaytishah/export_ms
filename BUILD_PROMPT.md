# Build Prompt — Export Management System (working name: EximOS)

> Paste everything below this line into Claude Code, opened in `d:\export_ms`.

---

## Role

You are a senior full-stack engineer and Indian EXIM domain expert. Build a production-grade, multi-tenant SaaS **Export Management System** for Indian exporters. It runs every step of an export: enquiry, quote, order, procurement, production, packing, documents, customs, shipment, payment, realisation and incentives. It also includes a GoHighLevel-style growth engine (CRM, campaigns, WhatsApp/email inbox) and a governed AI copilot.

## Source material: read these first

Everything the system must do is described in the files in this folder. Read them before you design anything:

| Source | What to take from it |
|---|---|
| `ExportOS_Complete_Product_Architecture_and_Development_Blueprint.pdf` | Master blueprint: 100+ modules, workflows, data model, stack, roadmap, QA |
| `EximOS_Export_Management_System_Blueprint.pdf` | 120+ capabilities, Indian regulatory logic (DGFT, ICEGATE, GST, FEMA, RBI), architecture |
| `export managementsystem/export managementsystem/Shipzy_System_Architecture_Spec.pdf` | Freight RFQs, forwarder bidding, shipment tracking, CHA checklist |
| `.../ExportCRM_Feature_Inventory_and_System_Architecture.pdf` | Export CRM, buyer pipeline, quotes, samples, follow-ups |
| `.../exim_ERPNext_App_System_Architecture.pdf` | ERP side: accounting, inventory, LC, incentives, licences |
| `.../BlueLink_ERP_Architecture_Blueprint.pdf` | Warehouse, purchasing, landed cost, multi-entity finance |
| `.../GoHighLevel CRM*.pdf` (3 files) | Growth engine: funnels, automations, omnichannel inbox, B2B sales ops |
| `.../screencapture-eximly-in-*.pdf` + `shipzy_test_frame.jpg` | UI and visual reference |
| `output/pdf/EmailOS_Product_and_System_Architecture.pdf` | Bulk email, deliverability, contact extraction, case desk |
| `output/pdf/Export_Buyer_Prospecting_Solution.pdf` | Buyer research and prospecting |
| `output/documents/SalesNayak_Features_and_ExportOS_Requirements.docx` | Sales-team field requirements |

Text extracts of every PDF are already in `tmp/export-feature-map/*.txt`. **`tmp/export-feature-map/feature_map.json` is the authoritative feature checklist** (9 domains, 36 modules, roughly 250 features). Every feature in it must map to a screen, an API, a background job, or an explicit "deferred" entry in `docs/FEATURE_COVERAGE.md`.

Where sources conflict, the ExportOS blueprint decides, then EximOS. Write each resolved conflict down in `docs/DECISIONS.md`.

## Feature scope (summary of feature_map.json)

1. **Sales & growth**: lead capture (forms, WhatsApp, IndiaMART/Alibaba, trade fairs, CSV) · buyer 360 CRM and Kanban pipelines · export costing (EXW→DDP Incoterm calculator, container loadability, FX buffer, margin floors) · quotes, RFQs, samples · multilingual funnels, catalogues, WhatsApp/email/SMS sequences, attribution.
2. **Orders & procurement**: PO OCR → PI → sales order → contract · LC/advance/CAD/TT milestones · partial or split shipments · purchase requests, vendor RFQ comparison, POs, GRN, 3-way match · imports and landed cost (BoE, duty, AA/EPCG) · domestic GST trade, merchant export, SEZ/EOU/deemed exports.
3. **Inventory & manufacturing**: multi-warehouse, bins, batch/lot/serial/expiry, FIFO/FEFO · MRP, multi-level BOM, work orders, yield/scrap, SION · job work and ITC-04 · QC with AQL, COA · packing: cartonisation, weights/CBM, GS1/SSCC labels, container stuffing plan, VGM.
4. **Documentation & compliance**: document studio with versioned templates, immutable issued snapshots and cross-document consistency checks · full export pack (CI, PL, shipping bill data, B/L, COO/REX, phyto, fumigation, BoE, bank docs) · GST (LUT, IRN/QR, e-way bill, GSTR-1/3B, RFD-01) · ICEGATE shipping bill, LEO, EGM · CHA checklist OCR · ITC-HS, SCOMET, sanctions screening, licence expiry, compliance calendar.
5. **Freight & logistics**: forwarder/CHA RFQs and bid comparison, rate cards · shipments (FCL/LCL/air/road/courier), bookings, containers, seals · milestone tracking, demurrage/detention clocks, POD · buyer, CHA, forwarder and supplier portals · Shopify/Amazon/Flipkart order sync.
6. **Finance & realisation**: double-entry GL, AR/AP, payment runs, TDS/TCS, P&L, multi-entity · LC (MT700/MT707), CAD, D/P, D/A, packing credit/PCFC, ECGC · FX rates, forwards, MTM revaluation · FIRC/FIRA matching, EDPMS/eBRC, FEMA realisation clocks · RoDTEP, RoSCTL, Drawback, IGST refund, e-scrips, AA/EPCG obligation ledgers.
7. **Communications & service**: omnichannel inbox (WhatsApp Business API, multi-mailbox email, SMS/DLT, VoIP) · case desk with SLAs and escalation · contact database, validation and extraction · bulk email with SPF/DKIM/DMARC, throttling, bounce/unsubscribe handling.
8. **Intelligence & controls**: AI copilot and agents (OCR, trade Q&A with citations, buyer research, outreach drafts, forecasts), each with human approval, tool scopes, budgets, traces and a kill switch · role dashboards, report builder, drill-down to source records · no-code workflows and approval chains · security: tenant isolation, SSO/MFA, field masking, append-only audit, DPDP consent and retention.
9. **Platform & ecosystem**: masters (entities, GSTIN, IEC, LUT, RCMC, AD code, buyers, products, HS, ports, banks) · custom fields, numbering series, global search · CSV/XLSX migration with rollback · SaaS plans, billing, quotas, white-label · mobile PWA with offline sync · integrations (GST IRP/GSP, ICEGATE, DGFT, banks, Tally/Zoho/ERPNext sync, carriers, webhooks, public API) · industry packs (food/agri, textile, pharma, stone, gems).

## Tech stack (from the blueprints; don't substitute without logging a decision)

- **Frontend:** Next.js (App Router) + React + TypeScript, Tailwind + shadcn/Radix, TanStack Table (virtualised), React Hook Form + Zod
- **Backend:** NestJS **modular monolith**. One deployable with strict domain modules that communicate through events. No microservices.
- **Data:** PostgreSQL with row-level security per tenant and JSONB for custom fields · Redis + BullMQ for jobs · S3-compatible private storage with signed URLs · Postgres full-text search first · pgvector for tenant-scoped RAG
- **Docs/PDF:** HTML templates rendered with Playwright/Chromium
- **Infra:** Docker Compose for local dev, transactional outbox, idempotent jobs, dead-letter queue, structured logs and metrics
- **Monorepo:** `apps/web`, `apps/api`, `packages/shared` (Zod schemas and types shared by web and API)

## Non-negotiable engineering rules

1. **One source of truth.** Order, packing and shipment data feeds every document. Never re-type data. When source data changes, the documents generated from it are flagged as stale.
2. **Issued documents are immutable.** Each one is a versioned snapshot with a revision diff.
3. **Regulatory values are effective-dated config**, never hard-coded. This covers RoDTEP rates, drawback, GST rates, FEMA deadlines and sanctions lists. Historical records keep the rule that applied on their date. Seed with clearly labelled sample values and mark them "verify before go-live".
4. **Every deadline is a clock** (FEMA realisation, LC expiry, licence expiry, free days, SLA). Each clock has an owner, a next action and escalation.
5. **AI proposes and a human approves.** No AI agent posts to the ledger, files with a government portal or messages a buyer without approval. Log every AI action.
6. **Tenant isolation is tested.** Write automated tests proving tenant A can never read tenant B's data.
7. **Money uses decimals, never floats.** Ledger postings must balance, and a test enforces it.
8. **Government and partner integrations sit behind adapters** with a mock or file-exchange fallback (ICEGATE, GSP, DGFT, banks, carriers). The system must work end to end with no live credentials.
9. Keep an append-only audit trail on every business record: actor, before/after values, timestamp.

## Delivery: build in stages, and each stage must run

Don't try to build everything at once. Work in this order (the roadmap from the ExportOS blueprint). Finish each stage, demo it, and commit before starting the next.

| Stage | Scope | Exit gate (must pass before moving on) |
|---|---|---|
| **0 · Plan** | Read all sources · write `docs/ARCHITECTURE.md`, `docs/DATA_MODEL.md` (ERD), `docs/FEATURE_COVERAGE.md` (every feature_map item → stage) | Documents reviewed with me before any code |
| **1 · Foundation** | Monorepo, auth (email + MFA), tenants/entities, RBAC, masters, app shell and navigation, global search, audit log, file storage, notifications, custom fields, CSV import | Tenant-isolation tests pass; master CRUD with audit works |
| **2 · Sales → Docs core** | Leads, buyer CRM, pipeline Kanban, costing/Incoterm calculator, quotes, PI, sales order, document engine, commercial invoice + packing list | **Golden path:** enquiry → quote → PI → order → invoice + packing list PDF, with snapshot and versioning |
| **3 · Supply chain** | Purchasing, GRN, 3-way match, inventory/batches, BOM, work orders, QC, packing and container plan | Trace from purchase through production to packed carton |
| **4 · Shipping & compliance** | Shipments, freight RFQ/bids, containers, tracking milestones, CHA checklist (OCR), shipping bill data, COO/certificates, licences, sanctions screening, compliance calendar | Control tower shows every shipment's status; the checklist gate blocks mismatches |
| **5 · Finance & realisation** | GL, AR/AP, receipts, FX/forwards, bank matching, FIRC/EDPMS/eBRC, LC lifecycle, export finance, incentives (RoDTEP/Drawback/IGST refund), AA/EPCG ledgers, shipment P&L | Postings balance; a sample shipment reconciles from invoice to realisation to incentive |
| **6 · Growth & AI** | Omnichannel inbox, WhatsApp/email sequences, bulk email and deliverability, funnels/forms, workflows/approvals, case desk, AI copilot and agents with governance | Consent-safe sends; every AI action approval-gated and traced |
| **7 · Ecosystem** | Buyer/CHA/forwarder/supplier portals, marketplace sync, PWA offline, Tally/Zoho sync, public API and webhooks, billing/plans, industry packs | Partner portal demo; API docs published |

**Demo data:** seed one realistic tenant: an Indian exporter shipping 1,000 boxes of tiles to a buyer in Dubai (shipment SHP-001, 14,000 kg gross), carried through every stage. The same shipment is the end-to-end test case.

## UI/UX

- Dense, fast, keyboard-friendly B2B UI (refer to the Eximly screenshots and the Shipzy frame). Left nav grouped by the 9 domains; role-based home dashboards.
- Every list has filters, saved views, bulk actions and CSV export. Every record has a timeline, comments, attachments and linked records.
- Status badges and a stage progress bar on orders and shipments. Next-best-action buttons are driven by workflow state.
- Accessible (WCAG AA), with INR and foreign currency side by side. Dates in Indian format; time-zone-aware buyer scheduling.

## Quality bar

- Unit tests for every calculator: costing, Incoterms, landed cost, GST, incentives, FX revaluation, carton/CBM.
- An e2e test (Playwright) for each stage's exit gate.
- `README.md` with one-command local setup (`docker compose up` plus seed).
- After each stage, update `docs/FEATURE_COVERAGE.md` to mark what is built, partial or deferred. Never claim a feature is done unless a test or demo shows it.

## Start now

Begin with **Stage 0**. Read the sources, then give me the architecture, the data model and the feature coverage map. Wait for my approval before writing application code.
