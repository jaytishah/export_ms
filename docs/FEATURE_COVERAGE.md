# Feature coverage

Source of truth: `tmp/export-feature-map/feature_map.json` (9 domains, 36 cards, **237 features**). Every feature maps to a stage and to how it is delivered, or is explicitly deferred.

**How to read this table**

- **Stage** is when the feature first ships. `2→6` means a first version ships in Stage 2 and the full feature in Stage 6 (the notes say what lands when).
- **Delivered as**: `S` = screen, `A` = API endpoint, `J` = background job.
- **Status** (updated 28-11-2026): `Planned` → `Partial` → `Built`. A feature becomes `Built` only when a test or a recorded demo step proves it. The note names the test. `Deferred` = out of this build, with the reason given.
- Golden-path features that the SHP-001 demo exercises are tested by `e2e/stage-N.spec.ts` (ARCHITECTURE §18).

## Summary by first stage

| Stage | Scope | Features first delivered |
|---|---|---|
| 1 | Foundation | 24 |
| 2 | Sales → docs core | 36 |
| 3 | Supply chain | 37 |
| 4 | Shipping & compliance | 39 |
| 5 | Finance & realisation | 34 |
| 6 | Growth & AI | 46 |
| 7 | Ecosystem | 15 |
| Deferred | Explicitly deferred | 6 |
| | **Total** | **237** |

## Sales & growth

### Lead capture & prospecting

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 1.1.1 | Enquiries from web forms, email, WhatsApp, ads, referrals and manual or CSV entry | 2→6 | S·A·J | Partial | Manual entry links a buyer, products, quantities and notes (`enquiries.spec` and `e2e/sales-enquiries.spec`). CSV and the public RFQ form are planned for Stage 2. Email, WhatsApp and ads ingestion land in Stage 6. |
| 1.1.2 | IndiaMART, Alibaba and other B2B portal imports where supported | 6 | A·J | Planned | LeadSource adapter + CSV-mapping fallback; live portal APIs only where vendor grants access |
| 1.1.3 | Trade fair calendar, QR registration, badge scanning and event follow-ups | 6 | S·A | Planned | Event calendar, QR registration form, badge scan (camera in PWA, St7), Day-0/3/10/21 follow-up template |
| 1.1.4 | Prospect lists by HS code, market, industry and buyer type | 6 | S·A | Planned | Prospect lists filtered by HS/market/industry/buyer type |
| 1.1.5 | Buyer research, company enrichment, source evidence and verification | 6 | S·A·J | Planned | Buyer Research agent: cited evidence records, human verifies before CRM write |
| 1.1.6 | Deduplication, fit and intent scoring, and round-robin or territory routing | 2→6 | S·A | Partial | Live duplicate warning while entering a buyer (similar legal name in the same country, or same website host); sales staff see only a count of colleagues' matches (`enquiries.spec.ts`, `e2e/sales-enquiries`). Enquiries route to the buyer's owner. Round-robin and territory routing arrive with web and email lead capture (St6), when unowned leads first exist; fit and intent scoring St6. |

### Buyer CRM & sales pipeline

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 1.2.1 | Buyer 360 with contacts, conversations, quotes, orders, shipments, payments and claims | 2 | S·A | Partial | Buyer record Trade tab: enquiries, open quotations, orders, order value per currency, last order date, plus this buyer's order and quotation registers, scoped to visible buyers (`trade.spec.ts`, `e2e/stage-2`). Contacts are on the record already; conversations, shipments, payments and claims tabs fill in with Stages 4–6. |
| 1.2.2 | Configurable Kanban and list stages from enquiry and sample to PI, won or lost | 2 | S·A | Partial | Kanban board over admin-configured stages (Company setup → Pipeline stages); drag or stage menu, server-validated moves: won needs an accepted quote, lost needs a reason (`pipeline.spec.ts`, `e2e/pipeline`). List view of stages is planned. |
| 1.2.3 | New buyer, distributor, trade fair and repeat-order pipelines | 2 | S·A | Planned | Seeded pipeline templates: new buyer, distributor, trade fair, repeat order |
| 1.2.4 | Deal value, probability, next step, competitors and win/loss reasons | 2 | S·A | Built | Stage probability, quote total or estimated value with weighted stage totals per currency, next step, competitors and win/loss reason, all audited (`pipeline.spec.ts`). |
| 1.2.5 | Sales tasks, SLA timers, territory and workload assignment | 2 | S·A·J | Partial | Next step with a due date runs an SLA clock that warns the owner and closes when the deal is won or lost (`pipeline.spec.ts`). Task lists, territory and workload assignment are planned. |
| 1.2.6 | Time-zone-aware booking, meeting links, sales forecasts and targets | 6 | S·A | Planned | Calendar adapter (mock) for meeting links; forecast = weighted pipeline; targets |

### Costing, quotes & samples

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 1.3.1 | Line-level material, labour, packing, freight, fees, insurance, finance and overhead | 2 | S·A | Partial | Line costs plus seller freight and insurance, margin and decimal quote totals (`trade.test.ts`). |
| 1.3.2 | EXW to DDP Incoterm calculator, container loadability and FX buffers | 2 | S·A | Partial | A quotation captures the chosen Incoterm and named place. The commercial FX buffer feeds its pricing calculation (`trade.test.ts`). |
| 1.3.3 | Incentive scenarios, price tiers, MOQ, validity and margin floors | 2 | S·A | Partial | Margin floor enforced through exception approval (`trade.spec.ts`). Price tiers, MOQ and incentive scenarios are planned. |
| 1.3.4 | RFQs and tenders, quote revisions, discounts and price approvals | 2 | S·A | Partial | Numbered quote, immutable revisions, approval permission and a validity clock on sending (`trade.spec.ts`). |
| 1.3.5 | Tracked PDF or Excel quotes, buyer acceptance and e-signature | 2→7 | S·A·J | Partial | Staff record buyer acceptance with a reference on the sent revision, and each revision downloads as a PDF (`trade.spec.ts`). Excel export, tracked share link and e-signature are planned. |
| 1.3.6 | Sample request, production, courier tracking, cost and buyer feedback | 2 | S·A | Partial | Samples per enquiry: product, quantity, purpose and cost; requested → in production → dispatched (courier + AWB) → delivered → buyer feedback with approval, in order, audited and scoped (`samples.spec.ts`, `e2e/pipeline`). Live courier tracking arrives with the St4 courier adapter. |

### Campaigns & automation

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 1.4.1 | Multilingual sites and funnels, custom domains, RFQ forms, surveys, quizzes and SEO | 6 | S·A | Planned | Funnels, RFQ forms, surveys/quizzes, SEO meta, multilingual labels; custom domains St7 |
| 1.4.2 | Digital catalogues, buyer price lists and shareable product media | 6 | S·A | Planned | Catalogue + buyer price-list share links |
| 1.4.3 | Meta, Google and LinkedIn lead capture, UTMs and revenue attribution | 6 | A·J | Planned | Meta/Google/LinkedIn LeadSource adapters (mock); UTM capture; attribution report |
| 1.4.4 | Time-zone-aware WhatsApp, email and SMS sequences, with opt-outs and reply stops | 6 | S·A·J | Planned | Sequences send in recipient time zone; stop on reply/opt-out/complaint (BR-26) |
| 1.4.5 | Quote and sample follow-ups, delivery feedback, reorders and win-back | 6 | J | Planned | Operational-event automations (delivered+7d feedback, reorder interval, quote viewed 3×) |
| 1.4.6 | Social planner, AI content and localisation, review requests, NPS and referrals | 6 | S·A·J | Planned | AI content + localisation, review/NPS/referral requests. Auto-posting to social platforms deferred (platform API approval) |

## Orders & procurement

### Sales orders & contracts

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 2.1.1 | Buyer PO capture and OCR, export PI, sales order and acknowledgement | 2→4 | S·A·J | Partial | A numbered pro forma invoice and sales order use the accepted quote. Staff can record the buyer PO reference (`e2e/stage-2.spec.ts`). |
| 2.1.2 | Signed contracts, revisions, renewals, clauses and linked LC terms | 2→5 | S·A | Partial | Clause library (terms of kind clause; five sample clauses as platform data, workspaces add their own). Orders select clauses; the sales contract PDF prints parties, ports, terms, lines, payment schedule and the clauses with seller and buyer signature blocks, following the order revision (`trade.spec.ts`, `e2e/stage-2`). Signed-copy upload, renewals and LC linking are planned. |
| 2.1.3 | Currency, Incoterms, ports, inspection, tolerance and delivery schedules | 2 | S·A | Partial | Order terms: Indian port of loading, port of discharge, final destination, latest shipment date, partial/transhipment, tolerance and inspection. They print on the invoice with country of origin and final destination; changes mark documents stale and issue requires them (`trade.spec.ts`, `e2e/stage-2`). Delivery schedules (split deliveries) are planned. |
| 2.1.4 | Order changes with buyer confirmation, approval and downstream checks | 2 | S·A·J | Partial | Amending an order revises the accepted quote with a required reason, then re-approval and buyer acceptance. Only then do the PI and order follow it, and issued documents go out of date. Issuing is blocked while an amendment is pending (`trade.spec.ts`, `e2e/stage-2`). Quantity changes and a field-level diff view are planned. |
| 2.1.5 | Stock reservation and availability, credit holds and make-or-buy shortage queues | 3 | S·A·J | Partial | Stock reservations against a sales order by location and batch; available = on hand − active reservations, enforced on adjustments, transfers and other reservations; release (`purchasing.spec.ts`, not yet run). Shortage queue and credit holds planned. |
| 2.1.6 | Recurring orders, split or merged orders, backorders and partial shipments | 4 | S·A | Planned | Split/merge, backorder, partial shipments via shipment lines (BR-12) |
| 2.1.7 | Advance, LC, CAD and TT payment milestones, plus quantity closeout | 2→5 | S·A·J | Partial | St2 built: the order carries a payment plan (advance, TT, CAD, LC, DA shares totalling 100%, each due days after order, dispatch or BL). Amounts follow the revision the order follows, and the first post-order milestone runs a collection clock (`trade.spec.ts`, `e2e/stage-2`). St5: receipts close milestones; quantity closeout. |

### Purchasing & suppliers

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 2.2.1 | Purchase requests from orders, stock shortages or material planning | 3 | S·A·J | Partial | Draft a purchase order from the reorder suggestions, pre-filled at the suggested quantities (`/purchasing/new?from=reorder`). Requests from SO shortages and MRP planned. |
| 2.2.2 | Multi-vendor RFQs and comparisons by price, lead time, quality and terms | 3 | S·A | Partial | Weighted comparison of supplier quotes on price, lead time, quality and credit (`compareQuotes`, `procure.test.ts`); Calculators page. Saved RFQs planned. |
| 2.2.3 | POs, back-to-back SO links, drop-ship, approvals and delivery commitments | 3 | S·A | Partial | Purchase orders to suppliers or job workers with INR lines, GST slabs and totals; optional back-to-back link to a sales order with line copy; draft edits with version checks, approval (`purchase.approve`), sent, closed or cancelled with reason; supplier PDF; register and links from the sales order (`purchasing.test.ts`, `purchasing.spec.ts`, `e2e/stage-3-purchasing`). Drop-ship and delivery commitment tracking are planned. |
| 2.2.4 | Goods receipt (GRN), supplier dispatch notices, rejects and receipt evidence | 3 | S·A | Partial | GRN against a sent PO: received, accepted and rejected quantities with reasons, batch and supplier challan; over-receipt refused; PO closes when fully received (`purchasing.spec.ts`, `e2e/stage-3-purchasing`). Photo evidence and supplier dispatch notices are planned. |
| 2.2.5 | PO–invoice and PO–GRN–invoice matching, duplicate and variance review | 3 | S·A | Partial | Three-way match of a supplier invoice against PO rates and accepted receipts with tolerances and amount at risk (`threeWayMatch`, `procure.test.ts`) on the PO page; duplicate invoice-number normalisation (`invoiceKey`). Saving invoices and AP posting planned (St5). |
| 2.2.6 | Purchase returns, vendor credits, service or job-work POs and advances | 3 | S·A | Planned | Advance postings St5 |
| 2.2.7 | Supplier scorecards, approved products, GST or MSME profile and bank checks | 3 | S·A·J | Planned | Penny-drop bank check via adapter (mock); GSTIN status check adapter |

### Imports & landed cost

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 2.3.1 | Import PO, supplier documents, Bill of Entry, clearance and GRN | 3 | S·A | Planned | BoE register |
| 2.3.2 | Assessable value, customs duty and import IGST input credit | 3 | S·A | Partial | `importDuty` calculator: BCD, SWS on BCD, IGST and cess on the duty-inclusive value, input credit (`calc.test.ts`); Calculators page. Bill of Entry capture planned. |
| 2.3.3 | Allocate duty, freight and insurance by quantity, value or weight | 3 | S·A | Partial | `landedCost` allocates charges by quantity, value or weight with exact largest-remainder rounding (`calc.test.ts`); Calculators page. Posting to receipts planned. |
| 2.3.4 | Landed-cost accruals, receipt costing updates and variance reconciliation | 3→5 | S·A | Planned | Costing in St3; GL accruals and variance postings St5 |
| 2.3.5 | AA or EPCG duty-free imports, licence balances and item linkage | 4 | S·A | Planned | Licence register + item linkage St4; balances ledger St5 |
| 2.3.6 | IDPMS and outward remittance matching, BoE and import registers | 5 | S·A | Planned | Outward remittance + IDPMS reconciliation |

### Domestic & special trade

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 2.4.1 | Domestic quotations, proforma invoices, GST tax invoices and vendor bills | 3 | S·A | Planned | Domestic doc types reuse document engine |
| 2.4.2 | State-aware CGST, SGST and IGST, separate series and partial fulfilment | 3 | S·A | Partial | `gstSplit`: CGST/SGST halves that sum exactly within a state, IGST across states or to a SEZ (`calc.test.ts`); Calculators page. Separate number series planned. |
| 2.4.3 | Credit or debit notes, returns, shortage and damage claims with evidence | 5 | S·A | Planned | Credit/debit notes post to GL; claims with evidence |
| 2.4.4 | Merchant-export procurement, supplier declarations and concessional GST clocks | 3 | S·A·J | Planned | Merchant-export 0.1% GST supplier clock (SAMPLE 90-day rule) |
| 2.4.5 | Linked import and export legs for merchanting trade, with deadline tracking | 5 | S·A·J | Planned | Linked import/export legs + outlay/completion clocks |
| 2.4.6 | SEZ, EOU and deemed export variants, plus services invoice, FIRC and SOFTEX reference | 4→5 | S·A | Planned | Tax-treatment enum on invoice from St2; SEZ/EOU/deemed docs St4; services FIRC/SOFTEX ref St5 |

## Inventory & manufacturing

### Inventory & warehouse

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 3.1.1 | Multi-warehouse, zones and bins, stock ledger, available and reserved stock | 3 | S·A | Partial | Insert-only stock ledger (trigger-enforced) with balances by product, location and batch; accepted receipts post automatically; Stock on hand page (`purchasing.spec.ts`, `e2e/stage-3-purchasing`). Zones, bins and reservations are planned. |
| 3.1.2 | Receipt, put-away, pick, transfer, outward challan and adjustment | 3 | S·A | Partial | Receipt (GRN), adjustments with a required reason, and transfers between locations as paired ledger entries; never below zero per location and batch (serialised by advisory lock); movement history with who, when and why (`purchasing.spec.ts`, `e2e/stage-3-purchasing`). Put-away, pick and outward challan are planned. |
| 3.1.3 | Barcode and QR scanning, cycle or physical counts and variance approvals | 3 | S·A | Partial | Count sheets per location (all stock, or chosen products for a cycle count) with book quantity frozen per product and batch at opening; counted quantities entered and re-entered; variance and % per line; beyond-tolerance or zero-book variances need an approval note; posting writes each difference as an adjustment; one open sheet per location (`stock-count.spec.ts`, `planning.test.ts`, Stock → Stock counts). Barcode/QR scanning (camera, keyboard wedge) and offline PWA (St7) planned. |
| 3.1.4 | Lot, batch, serial and expiry, supplier-to-buyer traceability and recalls | 3 | S·A | Partial | Batch on receipts, adjustments, material issue and production output; forward/backward lot trace from the stock ledger: supplier → lot, issued lot → produced lot via work order, lot → sales order via batch reservation (`planning.test.ts`, `production.spec.ts`, Production → Planning & trace). Serials, expiry and a recall workflow planned. |
| 3.1.5 | FIFO, weighted average and lot valuation, FEFO picking and ageing | 3 | S·A·J | Partial | `fifoIssue` and `weightedAverage` valuation helpers (`calc.test.ts`). Cost layers on the stock ledger planned. |
| 3.1.6 | In-transit, bonded and quarantine stock, low-stock and slow-moving alerts | 3 | S·A·J | Partial | Low-stock list via reorder suggestions on the Stock page (`purchasing.spec.ts`, not yet run). In-transit, bonded, quarantine and slow-moving alerts planned. |
| 3.1.7 | Reorder levels, replenishment suggestions and stock-out controls | 3 | S·A·J | Partial | Reorder level and quantity on products; suggestions from on hand + open PO quantity (`GET /v1/inventory/reorder`, `purchasing.spec.ts`, not yet run). |

### Planning & production

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 3.2.1 | MRP from sales demand, lead times, available stock and open POs | 3 | S·A·J | Partial | On-demand MRP: open sales-order lines less reservations, netted by low-level code against free stock, open PO and work-order balance; make/buy, reorder quantity as MOQ, start-by from lead time, late flag (`planning.test.ts`, `production.spec.ts`, Production → Planning & trace). One make and one buy lead time for all products; per-product lead times and converting planned orders to POs/WOs planned. |
| 3.2.2 | Multi-level BOM and recipes with versions, substitutes and scrap norms | 3 | S·A | Built | Versioned BOMs (draft → active → superseded, one active per product), line and process scrap norms, named substitutes, multi-level explosion to bought-in items with sub-assemblies deepest first, cycles refused on activation (`production.test.ts`, `production.spec.ts`). Recipe yields by weight planned. |
| 3.2.3 | Routing, work centres, capacity, supervisors and production schedules | 3 | S·A | Planned |  |
| 3.2.4 | Work orders, production sheets, material issue and finished goods receipt | 3 | S·A | Built | Numbered work orders on the active BOM version: release, material issue against the BOM (substitutes count toward their component) drawing down plant stock under the stock lock, good output posted to stock by batch, cancel refused once stock has moved (`production.spec.ts`). Printable production sheet planned. |
| 3.2.5 | Process and batch reports, yield, by-products, scrap and recoverable rejects | 3 | S·A | Partial | Output reports with good and scrap quantities, scrap reason required, batch; yield vs good + scrap and plan attainment, flagged below a 95% tolerance (BR-17) (`production.test.ts`). By-products and recoverable rejects planned. |
| 3.2.6 | Work-in-progress valuation, production cost roll-up and SION tracking | 3→5 | S·A | Partial | `costRollup`: material at unit cost plus conversion, spread over good output only (`production.test.ts`). WIP valuation needs cost layers on the stock ledger; SION consumption vs AA ledger St5. |

### Job work & quality

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 3.3.1 | Subcontractors, tailor or processor rates and job-work orders | 3 | S·A | Built | Numbered job-work orders (JW series) to partners of type job worker, with process, material sent and product returned, agreed yield, allowed wastage and rate per unit returned; amount payable from processed output (`job-work.spec.ts`, Production → Job work). |
| 3.3.2 | Material issue by challan, job-worker stock and processed goods receipt | 3 | S·A·J | Partial | Numbered challans draw stock out of the location (availability and QC holds checked); processed returns enter stock as the output product, unprocessed returns as the input; return-by date per challan (inputs 1 yr / capital goods 3 yr, SAMPLE rule) with days left and overdue flag (`job-work.spec.ts`, `planning.test.ts`). Returns are not yet matched FIFO to challans; printable challan planned. |
| 3.3.3 | Yield, wastage, party payments, material reconciliation and ITC-04 working | 3 | S·A | Partial | Reconciliation: input consumed at the agreed yield, unprocessed returned, wastage vs allowance, balance still with the job worker; over-returns refused; close only when nothing is out (`job-work.spec.ts`). ITC-04 export planned. |
| 3.3.4 | Incoming, in-process and pre-shipment inspections with AQL sampling | 3 | S·A | Partial | Incoming, in-process and pre-shipment inspections recorded against an accept/reject plan with critical, major and minor defects; critical defects always fail, and a failed lot is put on hold automatically (`quality.spec.ts`, Quality page). The sampling engine reads lot size → code letter → plan with arrow resolution from a configurable table (`samplingPlan`, `planning.test.ts`); no standard's values are shipped and the plan is entered by hand until a tenant table is configured. |
| 3.3.5 | QC holds and release, corrective action, evidence and batch test reports | 3 | S·A | Partial | Holds by product, location and batch (a batchless hold covers every batch), placed by hand or by a failed inspection; while active, issue, transfer, reservation and negative adjustment are refused (BR-15, enforced in `ensureAvailable`); release or reject needs a decision basis, and reject writes off the held balance (`quality.spec.ts`). CAPA records and attached test reports planned. |
| 3.3.6 | External inspection bookings, COA and buyer quality specifications | 3 | S·A | Planned | Inspection booking adapter (mock); COA document from QC data |

### Packing & dispatch

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 3.4.1 | Auto-cartonisation and palletisation, mixed-SKU cartons and carton series | 2→3 | S·A | Partial | St2 built: single-SKU package series numbered consecutively across lines, and shipping marks printed under Marks & Nos. on the invoice and packing list (`trade.test.ts`, `trade.spec.ts`, `e2e/stage-2`). St3: auto-cartonisation, mixed SKU, pallets. |
| 3.4.2 | Pack count, tare, net and gross weights, actual weighbridge entry and CBM | 2→3 | S·A | Partial | Packing defaults from the product master configuration. Changes require an audited reason (`trade.spec.ts`). |
| 3.4.3 | Buyer marks, GS1/SSCC labels, barcode scans and pick-to-pack validation | 3 | S·A | Partial | GS1 check digit and 18-digit SSCC generation, checked against GS1 published examples (`calc.test.ts`); SSCC list on the Calculators page. Label printing and scan validation planned. |
| 3.4.4 | Detailed or summary packing lists, load plans and container payload checks | 2→3 | S·A | Planned | St2: detailed + summary packing list. St3: load plan + payload checks |
| 3.4.5 | 2D/3D stuffing plan, weight distribution, seal checks and VGM | 3 | S·A | Partial | SOLAS method 2 VGM and container loadability (best of six orientations, capped by payload, 20GP/40GP/40HC) (`calc.test.ts`); Calculators page. Mixed-load stuffing plan and seal checks planned; 3D view deferred. |
| 3.4.6 | Dispatch readiness, loading photos and stock posting at billing or stuffing | 3→4 | S·A | Planned | Readiness + loading photos St3; stock posting at billing/stuffing (setting) St4 |

## Documentation & compliance

### Document studio & vault

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 4.1.1 | Linked order, packing, shipment, buyer and LC data populate document packs | 2 | S·A·J | Partial | One accepted quotation, order, shipment and packing record supply both issued PDFs (`e2e/stage-2.spec.ts`). |
| 4.1.2 | Versioned templates with fields, rules, translations, buyer layouts and preview | 2→4 | S·A | Planned | St2: versioned HTML templates, preview, buyer variants. St4: translations |
| 4.1.3 | Logos, seals, signatures, IRN QR, configurable columns, numbering and rounding | 2→4 | S·A | Partial | Authorised signatory block on every document and exporter bank details on the PI and invoice, frozen into issued snapshots; per-entity numbering and currency-precision rounding (`trade.spec.ts`). Logo and seal images, configurable columns and IRN QR are planned. |
| 4.1.4 | Immutable issued snapshots, revision diffs and stale-document alerts | 2 | S·A·J | Partial | For the commercial invoice and packing list, the shipment version identifies stale PDFs in the workflow. Packing changes show before/after values. The issued source snapshot and PDF bytes are append-only (`trade.spec.ts`, `e2e/stage-2.spec.ts`). |
| 4.1.5 | Automatically organised invoice and shipment folders, OCR search and retention | 2→7 | S·A·J | Partial | St2 built: document vault filing every issued revision by shipment with order, buyer, issue time and current, out-of-date or superseded status, searchable and scoped (`trade.spec.ts`, `e2e/stage-2`). St4: OCR text search. St7: retention enforcement. |
| 4.1.6 | Bulk PDF, Excel or ZIP, print, e-sign or DSC, and secure email or portal sharing | 4→7 | S·A·J | Planned | St4: bulk PDF/XLSX/ZIP, print, email, expiring share links. St7: e-sign + portal sharing. DSC signing deferred (local signer utility) |
| 4.1.7 | Cross-check HS, quantity, weights, values, ports, currency and party details | 2→4 | S·A | Partial | Validator v1 blocks issue when invoice and packing list lines, weights, HS codes, line amounts, totals or IGST disagree (`trade.test.ts`). Full DV rules across SB/BL/COO/LC in St4. |

### Export document packs

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 4.2.1 | Quotation, contract, PI, commercial or customs invoice and invoice-cum-packing list | 2 | S·A | Partial | Quotation (every revision), pro forma invoice, commercial invoice and an invoice-cum-packing list layout of each issued invoice revision download as PDF from one template (`trade.spec.ts`, `e2e/stage-2`). Contract and customs invoice are planned. |
| 4.2.2 | Packing or weight lists, label artwork, PO, delivery challan and Annexures A/C1 | 2→4 | S·A | Planned | St2: packing/weight list. St3: PO, delivery challan, labels. St4: Annexure A, C1 |
| 4.2.3 | Booking request, shipping instructions, B/L draft, B/L or AWB, VGM and shipment advice | 4 | S·A | Planned |  |
| 4.2.4 | Shipping bill data sheet, exporter, drawback, value, SCOMET and non-DG declarations | 4 | S·A | Planned |  |
| 4.2.5 | Preferential and non-preferential COO, FTA rules of origin, REX and application data | 4 | S·A | Planned | Data prep for DGFT CoO platform; FTA rules-of-origin samples (e.g. India-UAE CEPA) flagged SAMPLE |
| 4.2.6 | COA, inspection, insurance, fumigation, phytosanitary and health certificates | 4 | S·A | Planned | COA from QC (St3 data) |
| 4.2.7 | Self-sealing or SDF data, manufacturer, allergen, GMO, non-ETO and non-radiation declarations | 4→7 | S·A | Planned | Templates St4; food/agri declarations bundled in industry pack St7 |
| 4.2.8 | Bill of exchange, bank cover letters, beneficiary certificates, e-BRC evidence (exporter self-certified on DGFT, citing IRMs) and follow-up letters | 5 | S·A | Planned |  |

### GST & customs

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 4.3.1 | LUT and with-IGST exports, SEZ and deemed export tax treatment | 2 | S·A | Partial | Quotes choose LUT or IGST. Issue requires an LUT valid on the invoice date for the primary GSTIN, and the invoice prints the declaration, ARN or IGST amount (`trade.spec.ts`). SEZ and deemed exports are planned. |
| 4.3.2 | IRN and signed QR, e-way bill generation, updates, extension and cancellation | 4 | S·A·J | Planned | EInvoice/EWayBill adapters: mock + NIC JSON file exchange |
| 4.3.3 | GSTR-1 and 3B workings, HSN summary, GSTR-2B input-credit match and RFD-01 | 5 | S·A·J | Planned | Return workings + reconciliation jobs |
| 4.3.4 | Portal-ready JSON or authorised GSP integration for eligible filings | 4→5 | A·J | Planned | Portal JSON (file fallback) St4; GSP live adapter when credentials exist |
| 4.3.5 | ICEGATE shipping bill, LEO and EGM register, queries and amendments | 4 | S·A | Planned | SB register + Icegate adapter (mock/file/OCR) |
| 4.3.6 | CHA checklist OCR with invoice match, totals recalculation and approve or return | 4 | S·A·J | Planned | OCR adapter, independent recalculation, approve / send back (BR-21) |
| 4.3.7 | Readiness matrix by buyer, destination, LC, product or scheme, plus GST vs shipping-bill checks | 4 | S·A | Planned | Readiness matrix; GST vs SB checks (DV-019) |

### Trade rules & risk

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 4.4.1 | ITC-HS search, export policy, buyer-country duty, GST and scheme rates or caps | 1→4 | S·A | Partial | St1 built: HS master + search + effective-dated SAMPLE rates (`isolation`, `masters.spec` search). |
| 4.4.2 | Effective-dated rules and alerts for government, DGFT and customs updates | 1→4 | S·A·J | Partial | St1 built: rule store with valid_from/to, tenant override, rule pinning on clocks (`platform.spec`). Change alerts St4. |
| 4.4.3 | SCOMET, end-use and restricted-goods checks and licence quantities | 4 | S·A | Planned | SCOMET flag → compliance review; licence quantities |
| 4.4.4 | OFAC, UN, EU and UK sanctions checks for parties and vessels, with match review and re-screening | 4 | S·A·J | Planned | Sanctions adapter: list file import job, pg_trgm fuzzy match, review queue, re-screen on list update |
| 4.4.5 | Buyer verification via registries, domain checks, ECGC and country risk | 4→5 | S·A·J | Planned | St4: domain/DNS checks, country risk, registry adapter (mock). St5: ECGC limits |
| 4.4.6 | IEC, RCMC, AEO, FSSAI, APEDA and destination certificates, with expiry | 1 | S·A·J | Built | Exporter licence master + expiry clocks with warning/critical/breached and owner notification (`platform.spec` clock engine; `e2e/stage-1` home deadlines). |
| 4.4.7 | Compliance calendar, deadline clocks, cases, evidence and escalation | 1→4 | S·A·J | Partial | St1 built: clock engine, sweeper, notifications (`platform.spec`). Compliance calendar, cases, evidence St4.. Compliance clocks added (Dec 2026): FEMA realisation and Reg 13 per shipment, IEC annual update (30 June), CGST Rule 96A export under LUT (3 months from invoice), 0.1% merchant export (90 days from receipt) |

## Freight & logistics

### Freight procurement

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 5.1.1 | Sea or air RFQs to forwarders and CHAs, with route, load and cargo details | 4 | S·A | Planned |  |
| 5.1.2 | Invite-only or marketplace bids, itemised quotes and expiring quote links | 4→7 | S·A·J | Planned | St4: invite-only bids, itemised quotes, expiring quote links. St7: cross-tenant forwarder marketplace |
| 5.1.3 | Compare price, transit, routing, free days and missing charges | 4 | S·A | Planned |  |
| 5.1.4 | Negotiation rounds, split awards, approvals and booking from award | 4 | S·A | Planned | Award approval → booking |
| 5.1.5 | Contract rate cards, freight calculator, partner directory and lane scorecards | 4 | S·A | Planned |  |
| 5.1.6 | Freight, CHA, port, CFS, trucking and insurance costs, posted to the shipment | 4→5 | S·A | Planned | Cost lines on shipment St4; GL postings St5 |

### Shipments & containers

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 5.2.1 | Link multiple orders or invoices to a shipment, or split quantities across shipments | 2→4 | S·A | Partial | Order confirmation creates one numbered shipment that owns packing and the document history (`trade.spec.ts`). |
| 5.2.2 | Sea FCL/LCL, air, road, courier and post modes | 4 | S·A | Partial | Sea FCL/LCL, air, road and courier modes on the shipment booking (`shipping.test.ts`, `shipments.spec.ts` not yet run). |
| 5.2.3 | Carrier booking, voyage or flight, ETD/ETA, CFS or ICD and cutoff tracking | 4 | S·A·J | Partial | Carrier, booking number, vessel or flight, voyage, ports, ETD/ETA; document, VGM and gate-in cut-offs as deadline clocks closed by gate-in or departure (`shipping.test.ts`, `shipments.spec.ts` not yet run). CFS/ICD detail planned. |
| 5.2.4 | Factory, dock and air handling, stuffing plan, container and seal register | 4 | S·A | Partial | Container and seal register with ISO 6346 check-digit validation and tare (`shipping.test.ts`, `shipments.spec.ts` not yet run). Stuffing plan via Calculators (loadability). |
| 5.2.5 | Inland truck, driver, LR, e-way bill and transporter tracking | 4 | S·A | Planned | e-way bill via adapter |
| 5.2.6 | B/L draft review and approval, amendments and original, telex or eBL references | 4 | S·A | Partial | B/L or AWB number and type (original, telex, sea waybill, eB/L) on the booking (`shipping.test.ts`, `shipments.spec.ts` not yet run). Draft review and amendments planned. |

### Tracking & delivery

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 5.3.1 | Milestones from empty pickup and gate-in through departure and transshipment | 4 | S·A·J | Partial | Milestones from cargo ready, empty pickup, stuffing, gate-in and LEO through departure and transshipment; state follows the furthest milestone (`shipping.test.ts`, `shipments.spec.ts` not yet run). |
| 5.3.2 | Arrival, discharge, gate-out, delivery and empty return timeline | 4 | S·A·J | Partial | Arrival, discharge, gate-out, delivery and empty return on the same timeline (`shipping.test.ts`, `shipments.spec.ts` not yet run). |
| 5.3.3 | Carrier and courier feeds, map view, tracking links and manual updates | 4 | S·A·J | Partial | Manual milestone updates with who and when (`shipping.test.ts`, `shipments.spec.ts` not yet run). Carrier feeds and map planned. |
| 5.3.4 | ETA changes, port congestion, rollover, holds and buyer notifications | 4 | S·A·J | Planned | ETA change → buyer-update draft (sent only after approval) |
| 5.3.5 | Cutoff, demurrage and detention clocks with free days and estimated charges | 4 | S·A·J | Partial | Demurrage and detention estimate from discharge, gate-out and empty return with free days and daily rates, running until return (`shipping.test.ts`, `shipments.spec.ts` not yet run). |
| 5.3.6 | Proof of delivery, delivery exceptions, claims and shipment closeout | 4 | S·A | Planned | POD, exceptions, claims, closeout |

### Portals & marketplaces

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 5.4.1 | Buyer portal for quote, B/L or artwork approvals, PO upload, tracking, docs, payments and support | 7 | S·A | Planned |  |
| 5.4.2 | B2B catalogue with gated pricing, RFQs, web orders and reorders | 7 | S·A | Planned |  |
| 5.4.3 | CHA portal for checklist, filings, milestones, documents and invoices | 7 | S·A | Planned | Internal users upload CHA checklists from St4 |
| 5.4.4 | Forwarder bids, bookings and B/L drafts, plus supplier RFQs, PO and ASN updates | 7 | S·A | Planned |  |
| 5.4.5 | Scoped and branded access, expiring links and revocable partner invites | 7 | S·A | Planned | Share grants; expiring links exist from St4 |
| 5.4.6 | Shopify, Amazon, Flipkart and Meesho order sync and conversion to sales orders | 7 | A·J | Planned | Marketplace adapters (mock) + convert to sales order |

## Finance & realisation

### Accounting & cash

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 6.1.1 | Double-entry GL, charts of accounts, vouchers, auto-postings and reversals | 5 | S·A·J | Planned | Posting templates; balanced-journal DB trigger + test |
| 6.1.2 | AR/AP ageing, statements, collections, part-payments, advances, bills and credit notes | 5 | S·A | Planned |  |
| 6.1.3 | Payment runs, alternate payees, maker-checker, bank deposits and transfers | 5 | S·A | Planned | Payment run SELECTED→AUTHORISED→PAID with different actors |
| 6.1.4 | GR/IR clearing, stock and COGS, supplier accruals, fixed assets and recurring entries | 5 | S·A·J | Planned | GR/IR, COGS, accruals, recurring entries. Fixed-asset depreciation deferred |
| 6.1.5 | Shipment costs, general income, broker or rep commission, and job costing | 5 | S·A | Planned |  |
| 6.1.6 | TDS/TCS, cost centres, budgets, trial balance, P&L and balance sheet | 5 | S·A | Planned |  |
| 6.1.7 | Cash flow and working capital forecasts, branch P&L and multi-entity consolidation | 5 | S·A | Planned | Consolidation across entities |

### LC & export finance

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 6.2.1 | Letter of credit (LC) from SWIFT MT700, types, parties and linked orders | 5 | S·A | Planned | MT700 paste → field parse (deterministic; AI-assisted in St6) |
| 6.2.2 | MT707 amendments, tolerances, expiry, presentation and shipment terms | 5 | S·A·J | Planned | Clocks: latest shipment, presentation, expiry |
| 6.2.3 | Document checklist, discrepancy review, negotiation and acceptance | 5 | S·A | Planned | 46A → checklist; 47A → validation rules |
| 6.2.4 | CAD and D/P or D/A collections, bank submissions and reimbursement | 5 | S·A | Planned |  |
| 6.2.5 | Packing credit and PCFC, post-shipment discounting and loan refinancing | 5 | S·A | Planned | Weighted-rate logic (avoids ERPNext F-04) |
| 6.2.6 | Drawdowns, interest subvention under the Export Promotion Mission (Niryat Protsahan; replaced interest equalisation), bank limits, repayments and guarantees | 5 | S·A | Planned |  |
| 6.2.7 | ECGC limits, policies, declarations and claims, plus cargo insurance cover | 5 | S·A | Planned |  |

### FX, receipts & realisation

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 6.3.1 | Customs, bank and forward FX rates, history, rate locks and overrides | 1→5 | S·A·J | Partial | St1 built: FX rate master by rate type (customs/bank/RBI) with history and SAMPLE flag. Forwards and rate locks St5. |
| 6.3.2 | Exposure and natural hedges, forward booking, utilisation, rolls and cancellations | 5 | S·A | Planned | Forward booking/utilisation/cancellation (ERPNext T10–T11) |
| 6.3.3 | MTM, period-end revaluation and realised or unrealised FX gains and losses | 5 | S·A·J | Planned | Period-end revaluation job |
| 6.3.4 | Bank statement matching, UTR/SWIFT, charges, deductions and payment links | 5 | S·A·J | Planned | BankStatement adapter: MT940/CAMT/CSV |
| 6.3.5 | Match FIRC/FIRA remittances to invoices and shipping bills, with partial allocation | 5 | S·A | Planned | Many-to-many, partial, short-realisation reasons |
| 6.3.6 | FEMA clocks, EDPMS reconciliation, eBRC tracking, matching and self-certification support | 5 | S·A·J | Partial | Realisation and Reg 13 clocks per shipment, period by shipment date from the fema_realisation rule (9 months, 12 for INR, from 1 Oct 2026; SAMPLE until verified); EDPMS/e-BRC file import planned |
| 6.3.7 | Short realisation, write-offs, extension requests and GST refund reversal alerts | 5 | S·A·J | Planned |  |

### Incentives & authorisations

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 6.4.1 | Calculate RoDTEP, RoSCTL, Drawback and IGST refunds by shipping bill line | 5 | S·A | Partial | Quote estimate built (Dec 2026): RoDTEP and drawback per line from effective-dated rules (8→6→4-digit HS key), FOB value net of freight/insurance on carriage-paid terms, source and end date shown, sunset flagged; entitlements per SB line in St5 |
| 6.4.2 | Effective-dated eligibility, rate or unit caps, estimated vs actual and claim ageing | 5 | S·A | Planned | Effective-dated rules; claim ageing |
| 6.4.3 | Accrue receivables and reconcile claims, scrolls, bank credits and receipts | 5 | S·A·J | Planned | Accrual + claim settlement postings (ERPNext 14.2) |
| 6.4.4 | E-scrip register, expiry, transfer or sale, duty utilisation and GL entries | 5 | S·A | Planned |  |
| 6.4.5 | Advance Authorisation and EPCG import or export ledgers, SION and balances | 5 | S·A | Planned | Licence register from St4 |
| 6.4.6 | Export obligation blocks, average obligations, installation and expiry alerts | 5 | S·A·J | Planned | Obligation clocks with trajectory alerts |
| 6.4.7 | Extensions, redemption or EODC, reversals and claim evidence | 5 | S·A | Planned |  |

## Communications & service

### Omnichannel inbox

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 7.1.1 | Shared buyer timeline for WhatsApp, email, SMS, voice and supported social or web chat | 6 | S·A | Planned |  |
| 7.1.2 | Official WhatsApp templates, sessions, opt-in, media and delivery status | 6 | S·A·J | Planned | WhatsApp adapter (mock provider with delivery callbacks) |
| 7.1.3 | Multiple Gmail, Microsoft 365 and IMAP mailboxes, aliases, backfill and sync health | 6 | S·A·J | Planned | IMAP/SMTP first; Gmail/Graph adapters when credentials exist |
| 7.1.4 | Threading, safe deduplication, attachment scans and scoped case linking | 6 | S·A·J | Planned |  |
| 7.1.5 | VoIP and click-to-call, recording consent, transcription and call summaries | 6 | S·A·J | Planned | Telephony adapter (mock); live provider chosen later |
| 7.1.6 | Live chat, AI handoff, SMS templates and DLT support, and transaction notifications | 6 | S·A·J | Planned | Transactional email notifications exist from St1 |

### Case desk & SLAs

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 7.2.1 | Email-to-case IDs, validation, missing-information requests and queue routing | 6 | S·A·J | Planned |  |
| 7.2.2 | One case owner, department tasks, dependencies, blockers and parallel work | 6 | S·A | Planned |  |
| 7.2.3 | Business-hour clocks for response, handoff and resolution, with escalation | 6 | S·A·J | Planned | Business-hour clocks (clock engine + calendars) |
| 7.2.4 | Track customer promises against fulfilment, payment or dispatch evidence | 6 | S·A | Planned |  |
| 7.2.5 | Versioned response approvals, stale draft checks, send status and recovery | 6 | S·A | Planned | Approval bound to draft version (supersede on edit) |
| 7.2.6 | Customer confirmation, closure and reopening, plus knowledge base and support tickets | 6 | S·A | Planned |  |

### Contact data & extraction

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 7.3.1 | Contact database with multiple emails, tags, ownership, source and preferences | 6 | S·A | Planned |  |
| 7.3.2 | Map, preview, import and export contacts or historical email with error review | 6 | S·A·J | Planned | Reuses St1 import pipeline (preview, rollback) |
| 7.3.3 | Sort and filter saved lists, segment, split and deduplicate for review | 6 | S·A | Planned |  |
| 7.3.4 | Validate syntax, domain and optional mailbox status, with verification history | 6 | A·J | Planned | Syntax + DNS/MX checks; mailbox verifier adapter optional |
| 7.3.5 | Extract candidate emails from text, documents, selected folders, public sites and authorised mail | 6 | A·J | Planned | Extraction candidates land as pending review |
| 7.3.6 | Review evidence, consent and suppressions before adding contacts to campaigns | 6 | S·A | Planned | Consent/suppression gate before campaign eligibility |

### Bulk email & deliverability

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 7.4.1 | Email builder, personalisation, template variables, previews and test sends | 6 | S·A | Planned |  |
| 7.4.2 | Segments, approved audience snapshots, A/B splits and scheduled sequences | 6 | S·A·J | Planned | Frozen audience snapshot per approved campaign version |
| 7.4.3 | Authenticated sending domains, SPF/DKIM/DMARC, throttling and quotas | 6 | S·A·J | Planned | Sender-domain DNS checks; throttles per provider |
| 7.4.4 | Dispatch checks, pause and cancel, bounce, complaint and unsubscribe handling | 6 | S·A·J | Planned | RFC 8058 one-click unsubscribe |
| 7.4.5 | Sender reputation, delivery and reply reporting, and automatic sequence stops | 6 | S·A·J | Planned |  |
| 7.4.6 | Campaign replies routed to CRM and cases, with conversion and revenue attribution | 6 | S·A·J | Planned |  |

## Intelligence & controls

### Copilot & AI agents

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 8.1.1 | Trade Q&A with source citations, Ask AI, meeting summaries and translation | 6 | S·A·J | Planned | Answers cite KB source + effective date |
| 8.1.2 | Buyer research, lead qualification, outreach drafting, chat and voice agents | 6 | S·A·J | Planned | Voice agent via telephony adapter (mock) |
| 8.1.3 | OCR for PO, LC, invoices and CHA checklist, with field review and validation | 4→6 | S·A·J | Planned | St4: OCR adapter for CHA checklist + PO with field review. St5: LC MT700. St6: invoices/FIRC via agent |
| 8.1.4 | Document, trade compliance, procurement and production planning assistants | 6 | S·A·J | Planned |  |
| 8.1.5 | Shipment ETA, margin, FX, cash and demand forecasts, with risk and anomaly alerts | 6 | S·A·J | Planned | Forecasts labelled as estimates with confidence |
| 8.1.6 | Draft workflows from a prompt, simulate changes and route approvals | 6 | S·A | Planned | Draft → simulate → publish with approval |
| 8.1.7 | Human approval for sensitive actions, tool scopes, budgets, evaluation, traces and a kill switch | 6 | S·A·J | Planned | Proposals, approval gate, budgets, traces, evals, kill switch (rule 5) |

### Dashboards & reporting

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 8.2.1 | Role dashboards for owners, sales, export ops, finance, warehouse, QC and compliance | 1→6 | S·A | Partial | St1 built: home with setup checklist, deadlines, notifications (`e2e/stage-1`). Role widgets land per stage. |
| 8.2.2 | Pipeline, margins, cash, claims, shipment risk, loading and procurement queues | 2→5 | S·A | Partial | St2 built: Home sales overview with weighted open pipeline per currency and counts of quotes awaiting approval, expiring or expired, and orders missing terms or a payment plan, with unissued or out-of-date documents or a pending amendment, scoped to visible buyers (`trade.spec.ts`, `e2e/pipeline`). Procurement and loading St3, shipment risk St4, cash, margin and claims St5. |
| 8.2.3 | Buyer, rep, product, country and source KPIs, LTV, conversion and target variance | 6 | S·A | Planned |  |
| 8.2.4 | Sales, contract, stock, purchase, brokerage, freight, licence and realisation registers | 2→5 | S·A | Partial | St2 built: quotation and sales order registers with search, status, value and export document status (issued, out of date, not issued), scoped to visible buyers (`trade.spec.ts`, `e2e/stage-2`). Stock, purchase, freight, licence and realisation registers arrive with their stages. |
| 8.2.5 | Quote vs actual shipment P&L, inventory ageing and compliance exceptions | 5 | S·A | Planned |  |
| 8.2.6 | Report builder, pivots, scheduled delivery, Excel/CSV, embedded BI and natural-language queries | 1→6 | S·A·J | Partial | St1 built: CSV export on every master list, formula-injection safe (`masters.spec`). Builder/pivots/schedules St6. |
| 8.2.7 | Market intelligence by HS code, with demand, price and seasonality trends | — | — | Deferred | Needs a licensed trade-data provider |
| 8.2.8 | Drill-down to source records, metric definitions and reconciliation to ledger | 1→5 | S·A | Partial | St1 built: drill-down from home deadlines and audit log to source records. Metric definitions St5. |

### Workflows & approvals

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 8.3.1 | No-code triggers, branches, waits, actions, retries, versions and simulation | 6 | S·A·J | Planned |  |
| 8.3.2 | Sequential or parallel approvals by value, margin, risk, entity or document | 2 | S·A | Partial | Workspace rules: quotation margin floor and INR value limit. A breaching revision shows why, and only roles with `sales.approve_exception` (owner, admin) can approve it; others keep normal approval (`trade.test.ts`, `trade.spec.ts`). Sequential or parallel chains and rules for other documents are planned. |
| 8.3.3 | Delegation, escalation, re-approval after changes and reasoned overrides | 2 | S·A·J | Planned | Version-bound approvals; delegation; escalation via clocks |
| 8.3.4 | Task boards, recurring tasks, dependencies, checklists and timelines | 2→6 | S·A·J | Partial | St2 built: tasks on enquiries with assignee (notified) and due date (deadline clock), completion by assignee or editor, My tasks on Home, tenant-isolated (`tasks.spec.ts`, `e2e/pipeline`). More record types join as they land; boards, recurring tasks and dependencies in St6. |
| 8.3.5 | Record comments, mentions, one-to-one and team chat, presence and file sharing | 1→6 | S·A | Partial | St1 built: comments with mention notifications, attachments on every record. Team chat/presence St6. |
| 8.3.6 | Notification centre, email/WhatsApp/push digests, SOP library and role-based courses | 1→7 | S·A·J | Partial | St1 built: notification centre (in-app + SSE), email transport. Digests St6, SOP library St7. |

### Security & privacy

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 8.4.1 | Tenant isolation, scoped team and partner roles, field masking and access reviews | 1→7 | S·A | Partial | St1 built: tenant isolation (`isolation.spec`, 6 tests incl. every table), role scopes, field masking (`masters.spec`). Partner roles St7. |
| 8.4.2 | SSO, MFA, session or device controls and time-limited support access | 1→7 | S·A | Partial | St1 built: TOTP MFA with recovery codes, role-required MFA, sessions with idle/absolute expiry, revocation (`masters.spec` auth). SSO St7. |
| 8.4.3 | Encryption in transit and at rest, tenant keys, secure credentials and expiring links | 1 | A | Partial | St1 built: secrets sealed with AES-256-GCM and five-minute signed file links. `isolation.spec` covers valid, expired, anonymous and cross-tenant local downloads. |
| 8.4.4 | Append-only audit history with before and after, actor, version and export | 1 | S·A | Built | DB trigger audit on every table, UPDATE/DELETE revoked and blocked (`isolation.spec` append-only; `masters.spec` trail; `e2e/stage-1` timeline + audit log). |
| 8.4.5 | DPDP privacy and consent, data access or deletion, legal hold and retention | 6→7 | S·A·J | Planned | Consent St6; access/deletion requests, legal hold, retention St7 |
| 8.4.6 | India-region hosting, recovery controls and security monitoring | — | — | Deferred | Deployment-time (hosting region, recovery, monitoring); not provable in a local build |
| 8.4.7 | Incident response, security testing and readiness for ISO 27001 and SOC 2 | — | — | Deferred | Organisational programme; dependency audit runs in CI from St1 |

## Platform & ecosystem

### Workspace & master data

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 9.1.1 | Multi-entity, branch, fiscal year, GSTIN, IEC, LUT, RCMC, AD code and signatory profiles | 1 | S·A | Built | Legal entity, GSTIN (PAN check), LUT, licences, bank/AD code, locations, signatories (`masters.spec`; seed). |
| 9.1.2 | Buyers, suppliers and partners, products, HS/HSN, variants, UOM and packaging | 1 | S·A | Built | Buyers, addresses, contacts, partners, products, HS, units, pack configs via the generic master engine (`masters.spec`, `e2e/stage-1`).. HS codes carry edition (HS2022/HS2028), validity and source notification; unique per code per edition |
| 9.1.3 | Ports, lanes, carriers, containers, banks, currencies, terms, pricing and quality masters | 1 | S·A | Built | Ports, countries, currencies, FX, terms/Incoterms, container types; platform rows readable, not editable (`masters.spec`). |
| 9.1.4 | Feature and mode selection, custom fields, forms, entities, labels and numbering | 1→7 | S·A | Partial | St1 built: trade-mode settings, custom fields (`masters.spec`), number series with concurrency test (`platform.spec`). Custom entities St7. |
| 9.1.5 | Global search and shortcuts, bulk actions, saved views and activity timelines | 1 | S·A | Built | ⌘K palette over permission-aware search, saved views, bulk archive, record timelines (`e2e/stage-1`). |
| 9.1.6 | CSV/XLSX migration with mapping, deduplication, validation and rollback | 1 | S·A·J | Built | CSV/XLSX upload, auto-mapping, preview, commit, rollback of untouched rows (`platform.spec` import). |
| 9.1.7 | Accessible, localised workspace, locale, currency and holiday calendars | 1 | S·A | Partial | St1 built: keyboard focus, labelled controls, en-IN dates, Indian digit grouping (`shared.test`). Holiday calendars with SLA clocks St6. |

### SaaS, mobile & reliability

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 9.2.1 | Guided setup, trial or demo data, onboarding and first export workflow | 1→7 | S·A | Partial | St1 built: signup → MFA enrolment → workspace, demo tenant, setup checklist (`masters.spec` signup). Guided first export St7. |
| 9.2.2 | Plans, seats, add-ons, billing, quotas, usage meters, grace and offboarding | 7 | S·A·J | Planned | Billing adapter (mock); meters; entitlements on feature flags |
| 9.2.3 | Admin console, tenant health, white-labelling and multi-client workspaces | 7 | S·A | Planned | Includes multi-client workspace add-on (D-15) |
| 9.2.4 | Mobile PWA for leads, scans, photos, tasks and approvals, with offline sync | 7 | S·A·J | Planned | Offline queue + conflict rules (LWW for drafts, server-authoritative for postings) |
| 9.2.5 | Background job progress, replay-safe execution, retries and failed-job review | 1 | S·A·J | Built | `platform.spec` covers transactional enqueues, concurrent job claims, retry backoff, dead-letter replay, event idempotency and import progress. |
| 9.2.6 | Release flags, staged rollouts, logging, metrics, backups and restore drills | 1 | A | Partial | St1 built: structured JSON logs, /metrics, feature-flag table. Staged rollout UI St7; backups/restore drills at deployment. |
| 9.2.7 | Tenant export or restore, disaster recovery and support desk | 6→7 | S·A·J | Planned | Support desk reuses case desk St6; tenant export St7. DR deferred to deployment |

### Integrations & APIs

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 9.3.1 | GST IRP/GSP, ICEGATE, DGFT, bank statements, payments and authorised trade feeds | 4→5 | A·J | Planned | Adapters with mock + file fallback: GSP St4, ICEGATE St4, DGFT St4–5, banks/payments St5 |
| 9.3.2 | Native ledger or mapped Tally Prime, Zoho Books, ERPNext, SAP B1, Odoo and QuickBooks sync | 5→7 | A·J | Planned | Native ledger is the books of record (D-33). St5: one-way Tally voucher export. St7: Zoho/ERPNext export. SAP B1, Odoo, QuickBooks deferred |
| 9.3.3 | WhatsApp, email, SMS, telephony, forms, ads and marketplaces | 6→7 | A·J | Planned | Messaging/forms/ads St6; marketplaces St7 |
| 9.3.4 | Carriers, courier labels, e-signature, storage, BI and sanctions-list data providers | 4→7 | A·J | Planned | Carriers/couriers + sanctions data St4; e-sign, storage, BI St7 |
| 9.3.5 | Scoped API keys or OAuth, webhooks, rate limits, event logs and replay | 7 | S·A·J | Planned | OpenAPI docs, scoped keys/OAuth, HMAC webhooks with replay |
| 9.3.6 | Connector health, mapping, conflicts and sync reconciliation | 4→7 | S·A | Planned | Connector health console St4; mapping/conflict/reconciliation St7 |
| 9.3.7 | Assisted manual or file exchange when official API access is unavailable | 4 | S·A | Planned | File-exchange implementation ships with every government adapter |

### Industry & future packs

| ID | Feature | Stage | Delivered as | Status | Notes |
|---|---|---|---|---|---|
| 9.4.1 | Food, agri, spice and marine packs for origin, residue, health and cold chain | 7 | S·A | Planned | Pack = fields + templates + checklist rules + reports |
| 9.4.2 | Textile and apparel packs for style-size-colour, fabric, AQL and RoSCTL | 7 | S·A | Planned |  |
| 9.4.3 | Granite and stone slabs, engineering drawings, serials, spares and warranty | 7 | S·A | Planned | Granite/stone slab packing lists; engineering serials/spares/warranty |
| 9.4.4 | Pharma and chemical packs for COA, expiry, SDS, dangerous goods and destination rules | 7 | S·A | Planned |  |
| 9.4.5 | Market-specific pharma NDC/GTIN, serial traceability, recalls and licence checks | — | — | Deferred | Serialisation needs GS1/regulator integrations |
| 9.4.6 | US pharma options for DSCSA/EPCIS, suspicious-order monitoring, CSOS and ARCOS | — | — | Deferred | US regulatory programmes; out of India-first scope |
| 9.4.7 | Gems and handicrafts packs for provenance, sizing and custom documents | 7 | S·A | Planned |  |
| 9.4.8 | Expansion to country rule packs, electronic trade docs and partner trade finance | — | — | Deferred | Country packs, eBL/MLETR, partner trade finance: future vision (EximOS 15.4) |
