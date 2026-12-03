import { Injectable } from '@nestjs/common';
import { and, desc, eq, exists, inArray, isNull, sql } from 'drizzle-orm';
import {
  CommercialSnapshotSchema, ConfirmOrderSchema, Dec, QuoteCommandSchema, QuoteDraftSchema, SaveMilestonesSchema, SavePackingSchema,
  approvalExceptions, milestoneAmounts, MILESTONE_KINDS, OrderTermsSchema, type OrderTerms, type TermsSnapshot,
  defaultPacking, estimateIncentives, packingChanges, priceQuote, type CommercialSnapshot, type IncentiveRate, type PackingLine, type QuoteDraft, type QuoteStatus,
} from '@jahaaz/shared';
import { resolveRule, upsertExpiryClock } from '../core/clocks';
import { can, ctx, db } from '../core/context';
import { badRequest, conflict, forbidden, notFound } from '../core/errors';
import { nextNumber } from '../core/numbering';
import { emit } from '../core/platform';
import { fyOf, uuidv7 } from '../core/util';
import {
  buyer, country, hs_code, jobRun, port, tenant, term, opportunity, opportunityLine, pack_config, product, proforma, quotation,
  quoteRevision, salesOrder, shipment, uom,
} from '../db/schema';
import { MastersService } from './masters';

export const indiaDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', dateStyle: 'short' }).format(new Date());

const actor = () => ({ id: uuidv7(), tenant_id: ctx().tenantId!, created_by: ctx().userId, updated_by: ctx().userId });
const modified = (version: number) => ({ version: version + 1, updated_by: ctx().userId, updated_at: new Date() });

function inLineOrder<T extends { lineId: string }>(expected: { lineId: string }[], supplied: T[]): T[] {
  const byId = new Map(supplied.map((line) => [line.lineId, line]));
  if (expected.length !== supplied.length || expected.some(({ lineId }) => !byId.has(lineId))) {
    throw badRequest('Include each enquiry line exactly once');
  }
  return expected.map(({ lineId }) => byId.get(lineId)!);
}

@Injectable()
export class TradeService {
  constructor(private readonly masters: MastersService) {}

  async enquiry(id: string, lock = false) {
    const c = ctx();
    const own = c.scope === 'own' ? eq(buyer.owner_id, c.userId!) : undefined;
    if (lock) {
      const [locked] = await db().select({ id: opportunity.id }).from(opportunity).where(and(
        eq(opportunity.id, id), own ? exists(db().select({ id: buyer.id }).from(buyer).where(and(eq(buyer.id, opportunity.buyer_id), own))) : undefined,
      )).for('update');
      if (!locked) throw notFound('Enquiry');
    }
    const query = db().select({
      id: opportunity.id, title: opportunity.title, buyerId: opportunity.buyer_id, ownerId: opportunity.owner_id,
      buyerName: sql<string>`${buyer.legal_name}`, buyerAddress: sql<string | null>`${buyer.address}`,
      buyerCountry: sql<string>`${country.name}`, currencyId: sql<string | null>`${buyer.default_currency_id}`,
      incotermId: sql<string | null>`${buyer.default_incoterm_id}`, paymentTerms: sql<string | null>`${buyer.payment_terms}`,
    }).from(opportunity).innerJoin(buyer, eq(buyer.id, opportunity.buyer_id)).innerJoin(country, eq(country.id, buyer.country_id))
      .where(and(eq(opportunity.id, id), own));
    const [row] = await query;
    if (!row) throw notFound('Enquiry');
    return row;
  }

  enquiryLines(id: string) {
    return db().select({
      lineId: opportunityLine.id, productId: opportunityLine.product_id, quantity: opportunityLine.quantity,
      unit: sql<string>`${uom.code}`, sku: sql<string>`${product.sku}`, hsCode: sql<string>`${hs_code.code}`,
      description: sql<string>`coalesce(nullif(${product.export_description}, ''), ${product.name})`,
    }).from(opportunityLine).innerJoin(product, eq(product.id, opportunityLine.product_id))
      .innerJoin(uom, eq(uom.id, opportunityLine.uom_id)).innerJoin(hs_code, eq(hs_code.id, product.hs_code_id))
      .where(eq(opportunityLine.opportunity_id, id)).orderBy(opportunityLine.line_no);
  }

  async currentQuote(id: string) {
    const [row] = await db().select({ head: quotation, current: quoteRevision }).from(quotation)
      .innerJoin(quoteRevision, and(eq(quoteRevision.quotation_id, quotation.id), eq(quoteRevision.revision, quotation.revision)))
      .where(eq(quotation.opportunity_id, id));
    return row;
  }

  async fulfilment(quotationId: string) {
    const [row] = await db().select({ proforma, order: salesOrder, shipment }).from(proforma)
      .leftJoin(salesOrder, eq(salesOrder.proforma_id, proforma.id)).leftJoin(shipment, eq(shipment.sales_order_id, salesOrder.id))
      .where(eq(proforma.quotation_id, quotationId));
    return row;
  }

  async workspace(id: string) {
    const enquiry = await this.enquiry(id);
    const lines = await this.enquiryLines(id);
    const quote = await this.currentQuote(id);
    const fulfilment = quote ? await this.fulfilment(quote.head.id) : undefined;
    const shipping = fulfilment?.shipment;
    const history = quote ? await db().select({
      revision: quoteRevision.revision, createdAt: quoteRevision.created_at,
      total: sql<string>`${quoteRevision.snapshot}->>'total'`,
      currency: sql<string>`${quoteRevision.snapshot}->'currency'->>'code'`,
      amendmentReason: sql<string | null>`${quoteRevision.pricing}->>'amendmentReason'`, id: quoteRevision.id,
    }).from(quoteRevision).where(eq(quoteRevision.quotation_id, quote.head.id)).orderBy(desc(quoteRevision.revision)) : [];
    const [issueJob] = shipping?.issue_job_id ? await db().select({ status: jobRun.status, error: jobRun.error }).from(jobRun)
      .where(eq(jobRun.id, shipping.issue_job_id)) : [];
    return {
      shipmentId: shipping?.id,
      enquiry: { ...enquiry, lines },
      quote: quote ? {
        number: quote.head.number, revision: quote.head.revision, status: quote.head.status,
        reference: quote.head.acceptance_reference, snapshot: quote.current.snapshot, pricing: quote.current.pricing,
        approvalExceptions: approvalExceptions(quote.current.pricing, quote.current.snapshot.total, await this.approvalRules()),
        incentives: await this.incentives(quote.current.snapshot, quote.current.pricing),
        history: history.map(({ id: _id, ...h }) => ({ ...h, createdAt: h.createdAt.toISOString() })),
        orderRevision: history.find((h) => h.id === fulfilment?.proforma.quote_revision_id)?.revision ?? null,
      } : null,
      proforma: fulfilment ? { number: fulfilment.proforma.number, createdAt: fulfilment.proforma.created_at.toISOString() } : null,
      order: fulfilment?.order ? await this.orderView(fulfilment.order, fulfilment.proforma.quote_revision_id) : null,
      shipment: shipping ? {
        number: shipping.number, version: shipping.version, packing: shipping.packing, reason: shipping.packing_reason, marks: shipping.marks,
        defaults: shipping.packing ?? await this.packingDefaults(quote!.current.snapshot),
        issueJob: issueJob ? { status: issueJob.status, error: issueJob.error ? 'PDF generation failed. Try issuing the documents again.' : null } : null,
      } : null,
    };
  }

  async saveQuote(id: string, input: unknown) {
    const draft = QuoteDraftSchema.parse(input);
    const enquiry = await this.enquiry(id, true);
    const quote = await this.currentQuote(id);
    // Revising an accepted quotation is an order amendment: it needs a reason and goes through approval and buyer acceptance again.
    if (quote?.head.status === 'accepted' && !draft.amendmentReason) {
      throw badRequest('Give the amendment reason to revise an accepted quotation', { amendmentReason: 'Required for an amendment' });
    }
    if (quote?.head.status !== 'accepted') delete draft.amendmentReason;
    if ((quote?.head.revision ?? 0) !== draft.expectedRevision) throw conflict('The quotation changed. Reload it before saving.');
    if (quote && quote.head.entity_id !== draft.entityId) throw badRequest('Use the exporter associated with this quotation number');
    const today = indiaDate();
    if (draft.validUntil < today) throw badRequest('Choose today or a future date for quotation validity');
    if (draft.taxTreatment === 'lut') delete draft.igstPct;
    else if (!draft.igstPct || new Dec(draft.igstPct).lte(0)) throw badRequest('Enter the IGST rate for an export on payment of IGST', { igstPct: 'Enter a rate above 0' });

    const exporter = await this.masters.get('legal_entity', draft.entityId);
    const currency = await this.masters.get('currency', draft.currencyId);
    const term = await this.masters.get('term', draft.incotermId);
    const lines = await this.enquiryLines(id);
    if (exporter.archived_at || currency.archived_at || term.archived_at || term.kind !== 'incoterm') {
      throw badRequest('Choose an active exporter, currency and Incoterm');
    }
    const decimals = currency.minor_units as number;
    if (decimals < 0 || decimals > 4) throw badRequest('Use a currency with at most four decimal places');
    draft.lines = inLineOrder(lines, draft.lines);
    const priced = priceQuote(lines, draft, decimals);
    if (priced.lines.some((line) => new Dec(line.amount).lte(0))) throw badRequest('Each quoted amount must be greater than zero');
    const snapshot = CommercialSnapshotSchema.parse({
      exporter: { id: exporter.id, name: exporter.legal_name, address: exporter.address ?? '', iec: exporter.iec },
      buyer: { id: enquiry.buyerId, name: enquiry.buyerName, address: enquiry.buyerAddress ?? '', country: enquiry.buyerCountry },
      currency: { id: currency.id, code: currency.code, decimals }, incoterm: { id: term.id, code: term.code },
      namedPlace: draft.namedPlace, paymentTerms: draft.paymentTerms, validUntil: draft.validUntil,
      lines: lines.map((line, index) => ({ ...line, ...priced.lines[index] })), total: priced.total,
    });
    const historyId = quote?.head.id ?? uuidv7();
    const revision = draft.expectedRevision + 1;
    const fy = fyOf(today);
    const number = quote?.head.number ?? await nextNumber(draft.entityId, 'quotation', fy);
    if (quote) {
      await db().update(quotation).set({ revision, status: 'draft', ...modified(quote.head.version) }).where(eq(quotation.id, historyId));
      if (quote.head.status === 'sent') await this.quoteExpiry(enquiry, number, null);
    } else {
      await db().insert(quotation).values({ ...actor(), id: historyId, opportunity_id: id, entity_id: draft.entityId, fy, number, status: 'draft', revision });
    }
    await db().insert(quoteRevision).values({ ...actor(), quotation_id: historyId, revision, pricing: draft, snapshot });
    await emit({ type: 'sales.quotation.revised', aggregateType: 'sales.quotation', aggregateId: historyId, payload: { revision } });
    return { number, revision };
  }

  async advanceQuote(id: string, input: unknown) {
    const command = QuoteCommandSchema.parse(input);
    if (!can(command.action === 'approve' ? 'sales.approve' : 'buyers.write')) throw forbidden();
    const enquiry = await this.enquiry(id, true);
    const quote = await this.currentQuote(id);
    if (!quote) throw notFound('Quotation');
    if (quote.head.revision !== command.revision) throw conflict('The quotation changed. Reload its current revision.');
    const steps = {
      approve: ['draft', 'approved'], mark_sent: ['approved', 'sent'], accept: ['sent', 'accepted'],
    } as const satisfies Record<string, readonly [QuoteStatus, QuoteStatus]>;
    const [from, to] = steps[command.action];
    if (quote.head.status === to) return { status: to };
    if (quote.head.status !== from) throw conflict('Complete the previous quotation step first');
    if (quote.current.snapshot.validUntil < indiaDate()) throw conflict('This quotation has expired. Save a new revision with a current validity date.');
    if (command.action === 'approve') {
      const exceptions = approvalExceptions(quote.current.pricing, quote.current.snapshot.total, await this.approvalRules());
      if (exceptions.length && !can('sales.approve_exception')) {
        throw forbidden(`This quotation needs exception approval: ${exceptions.join('; ')}.`);
      }
    }
    const acceptance_reference = command.action === 'accept' ? command.reference : null;
    await db().update(quotation).set({ status: to, acceptance_reference, ...modified(quote.head.version) }).where(eq(quotation.id, quote.head.id));
    if (to === 'accepted') await this.applyAmendment(quote.head.id, quote.current.id);
    if (to === 'sent' || to === 'accepted') await this.quoteExpiry(enquiry, quote.head.number, to === 'sent' ? quote.current.snapshot.validUntil : null);
    await emit({ type: `sales.quotation.${to}`, aggregateType: 'sales.quotation', aggregateId: quote.head.id, payload: { revision: command.revision } });
    return { status: to };
  }

  /** Buyer accepted a revised quotation after the PI: the PI and order follow it and issued documents go out of date. */
  private async applyAmendment(quotationId: string, revisionId: string) {
    const chain = await this.fulfilment(quotationId);
    if (!chain || chain.proforma.quote_revision_id === revisionId) return;
    await db().update(proforma).set({ quote_revision_id: revisionId, ...modified(chain.proforma.version) }).where(eq(proforma.id, chain.proforma.id));
    if (chain.shipment) {
      await db().update(shipment).set({ ...modified(chain.shipment.version), packing_reason: 'Order amended', issue_job_id: null }).where(eq(shipment.id, chain.shipment.id));
    }
    await emit({ type: 'ord.sales_order.amended', aggregateType: 'ord.proforma_invoice', aggregateId: chain.proforma.id, payload: { revisionId } });
  }

  /** RoDTEP and drawback this quote would earn at today's rates; an 8-digit rate wins over 6, then 4 digits. */
  private async incentives(snapshot: CommercialSnapshot, pricing: QuoteDraft) {
    const on = indiaDate();
    const lookup = async (kind: string, prefix: string, hs: string, cap: string): Promise<IncentiveRate | null> => {
      for (const key of [hs, hs.slice(0, 6), hs.slice(0, 4)]) {
        const r = await resolveRule<Record<string, string | null>>(kind, `${prefix}:${key}`, on);
        if (r) return { ratePct: r.value.rate_pct!, capPerUnitInr: r.value[cap] ?? null, validTo: r.validTo, source: r.sourceRef ?? '', isSample: r.isSample };
      }
      return null;
    };
    const rates = new Map<string, { rodtep: IncentiveRate | null; drawback: IncentiveRate | null }>();
    for (const hs of new Set(snapshot.lines.map((l) => l.hsCode))) {
      rates.set(hs, { rodtep: await lookup('rodtep_rate', 'ITCHS', hs, 'cap_per_uqc'), drawback: await lookup('drawback_rate', 'DBK', hs, 'cap_per_unit') });
    }
    return estimateIncentives({
      incoterm: snapshot.incoterm.code, fxRate: pricing.fxRate, freightInr: pricing.freightInr, insuranceInr: pricing.insuranceInr,
      validUntil: snapshot.validUntil, lines: snapshot.lines, costs: Object.fromEntries(pricing.lines.map((l) => [l.lineId, l.unitCostInr])),
    }, (hs) => rates.get(hs)!);
  }

  private async approvalRules() {
    const [row] = await db().select({ settings: tenant.settings }).from(tenant).where(eq(tenant.id, ctx().tenantId!));
    return (row?.settings as { approvals?: { marginFloorPct?: string; valueLimitInr?: string } } | undefined)?.approvals;
  }

  private quoteExpiry(enquiry: { id: string; ownerId: string }, number: string, dueDate: string | null) {
    return upsertExpiryClock({
      subjectType: 'sales.opportunity', subjectId: enquiry.id, title: `Quotation ${number}`, dueDate, ownerId: enquiry.ownerId,
      warnDays: [7, 3, 1], nextAction: 'Follow up on quotation',
    });
  }

  /** Order with its payment plan priced from the quotation revision the order follows. */
  private async orderView(order: typeof salesOrder.$inferSelect, revisionId: string) {
    const [followed] = await db().select({ snapshot: quoteRevision.snapshot }).from(quoteRevision).where(eq(quoteRevision.id, revisionId));
    const { total, currency } = followed!.snapshot;
    const plan = order.payment_milestones ?? [];
    const amounts = milestoneAmounts(total, currency.decimals, plan);
    return {
      id: order.id, number: order.number, buyerPo: order.buyer_po, version: order.version, currency: currency.code,
      milestones: plan.map((milestone, i) => ({ ...milestone, amount: amounts[i]! })),
      terms: order.terms, printedTerms: order.terms ? await this.printedTerms(order.terms) : null,
    };
  }

  /** Resolves port names for printing. Exporter origin is India for every workspace today. */
  async printedTerms(terms: OrderTerms): Promise<TermsSnapshot> {
    const rows = await db().select({ id: sql<string>`${port.id}`, name: sql<string>`${port.name}`, code: sql<string>`${port.unlocode}`, country: sql<string>`${country.code}` })
      .from(port).innerJoin(country, eq(country.id, port.country_id)).where(inArray(port.id, [terms.loadingPortId, terms.dischargePortId]));
    const label = (id: string) => { const p = rows.find((r) => r.id === id); return p ? `${p.name} (${p.code})` : 'Unknown port'; };
    return {
      loadingPort: label(terms.loadingPortId), dischargePort: label(terms.dischargePortId), finalDestination: terms.finalDestination,
      countryOfOrigin: 'India', latestShipment: terms.latestShipment, partialShipment: terms.partialShipment,
      transhipment: terms.transhipment, tolerancePct: terms.tolerancePct, inspection: terms.inspection,
    };
  }

  /** Everything the sales contract prints, from the order and the quotation revision it follows. */
  async contract(id: string) {
    await this.enquiry(id);
    const quote = await this.currentQuote(id);
    const chain = quote ? await this.fulfilment(quote.head.id) : undefined;
    if (!chain?.order) throw notFound('Sales order');
    if (!chain.order.terms) throw conflict('Set the order terms before printing the sales contract');
    const [followed] = await db().select({ snapshot: quoteRevision.snapshot, revision: quoteRevision.revision })
      .from(quoteRevision).where(eq(quoteRevision.id, chain.proforma.quote_revision_id));
    const ids = chain.order.terms.clauseIds ?? [];
    const rows = ids.length ? await db().select({ id: sql<string>`${term.id}`, name: sql<string>`${term.name}`, text: sql<string | null>`${term.printed_text}` })
      .from(term).where(inArray(term.id, ids)) : [];
    const view = await this.orderView(chain.order, chain.proforma.quote_revision_id);
    return {
      entityId: quote!.head.entity_id, number: chain.order.number, buyerPo: chain.order.buyer_po, quoteNumber: quote!.head.number,
      revision: followed!.revision, commercial: followed!.snapshot, terms: view.printedTerms!, milestones: view.milestones,
      clauses: ids.map((clauseId) => rows.find((r) => r.id === clauseId)).filter((r) => !!r).map((r) => ({ name: r.name, text: r.text ?? '' })),
    };
  }

  async saveTerms(id: string, input: unknown) {
    const { expectedVersion, ...terms } = OrderTermsSchema.parse(input);
    await this.enquiry(id, true);
    const quote = await this.currentQuote(id);
    const chain = quote ? await this.fulfilment(quote.head.id) : undefined;
    if (!chain?.order) throw conflict('Confirm the sales order before setting its terms');
    if (chain.order.version !== expectedVersion) throw conflict('The order changed. Reload it before saving.');
    const ports = await db().select({ id: sql<string>`${port.id}`, country: sql<string>`${country.code}`, archived: port.archived_at })
      .from(port).innerJoin(country, eq(country.id, port.country_id)).where(inArray(port.id, [terms.loadingPortId, terms.dischargePortId]));
    const loading = ports.find((p) => p.id === terms.loadingPortId);
    if (!loading || loading.archived || !ports.some((p) => p.id === terms.dischargePortId)) throw badRequest('Choose active ports');
    if (loading.country !== 'IN') throw badRequest('The port of loading must be in India', { loadingPortId: 'Choose an Indian port or ICD' });
    if (terms.latestShipment && terms.latestShipment < indiaDate()) throw badRequest('The latest shipment date has passed', { latestShipment: 'Choose today or later' });
    terms.clauseIds = [...new Set(terms.clauseIds)];
    if (terms.clauseIds.length) {
      const found = await db().select({ id: sql<string>`${term.id}` }).from(term)
        .where(and(inArray(term.id, terms.clauseIds), eq(term.kind, 'clause'), isNull(term.archived_at)));
      if (found.length !== terms.clauseIds.length) throw badRequest('Choose active clauses from the clause library', { clauseIds: 'Unknown clause' });
    }
    const stored: OrderTerms = { ...terms, latestShipment: terms.latestShipment || null, inspection: terms.inspection || null };
    await db().update(salesOrder).set({ terms: stored, ...modified(chain.order.version) }).where(eq(salesOrder.id, chain.order.id));
    // Terms print on the invoice and packing list, so a change makes issued documents stale.
    if (chain.shipment) await db().update(shipment).set({ ...modified(chain.shipment.version), packing_reason: 'Order terms changed', issue_job_id: null }).where(eq(shipment.id, chain.shipment.id));
    await emit({ type: 'ord.sales_order.terms_set', aggregateType: 'ord.sales_order', aggregateId: chain.order.id });
    return { version: chain.order.version + 1 };
  }

  async saveMilestones(id: string, input: unknown) {
    const { expectedVersion, milestones } = SaveMilestonesSchema.parse(input);
    const enquiry = await this.enquiry(id, true);
    const quote = await this.currentQuote(id);
    const chain = quote ? await this.fulfilment(quote.head.id) : undefined;
    if (!chain?.order) throw conflict('Confirm the sales order before setting payment milestones');
    if (chain.order.version !== expectedVersion) throw conflict('The order changed. Reload it before saving.');
    await db().update(salesOrder).set({ payment_milestones: milestones, ...modified(chain.order.version) }).where(eq(salesOrder.id, chain.order.id));
    // The first milestone due a fixed number of days after the order gets a collection clock; receipts close it (Stage 5).
    const view = await this.orderView({ ...chain.order, payment_milestones: milestones }, chain.proforma.quote_revision_id);
    const first = view.milestones.find((m) => m.trigger === 'order');
    const ordered = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(chain.order.created_at);
    const due = first ? new Date(Date.parse(`${ordered}T00:00:00Z`) + first.days * 86_400_000).toISOString().slice(0, 10) : null;
    await upsertExpiryClock({
      subjectType: 'ord.sales_order.payment', subjectId: chain.order.id, dueDate: due, ownerId: enquiry.ownerId, warnDays: [3, 1],
      title: `${chain.order.number}: ${first ? `${MILESTONE_KINDS[first.kind]} ${view.currency} ${first.amount}` : 'payment'}`,
      nextAction: 'Collect payment from the buyer',
    });
    await emit({ type: 'ord.sales_order.milestones_set', aggregateType: 'ord.sales_order', aggregateId: chain.order.id });
    return { version: chain.order.version + 1 };
  }

  async makeProforma(id: string) {
    await this.enquiry(id, true);
    const quote = await this.currentQuote(id);
    if (quote?.head.status !== 'accepted') throw conflict('Record quotation acceptance before creating a pro forma invoice');
    const existing = await this.fulfilment(quote.head.id);
    if (existing) return { number: existing.proforma.number };
    const fy = fyOf(indiaDate());
    const entity_id = quote.head.entity_id;
    const number = await nextNumber(entity_id, 'proforma_invoice', fy);
    const row = { ...actor(), quotation_id: quote.head.id, quote_revision_id: quote.current.id, entity_id, fy, number };
    await db().insert(proforma).values(row);
    await emit({ type: 'ord.proforma_invoice.created', aggregateType: 'ord.proforma_invoice', aggregateId: row.id });
    return { number };
  }

  async confirmOrder(id: string, input: unknown) {
    const { buyerPo } = ConfirmOrderSchema.parse(input);
    await this.enquiry(id, true);
    const quote = await this.currentQuote(id);
    const existing = quote ? await this.fulfilment(quote.head.id) : undefined;
    if (!existing) throw conflict('Create the pro forma invoice before confirming an order');
    if (existing.order) return { number: existing.order.number };
    const fy = fyOf(indiaDate());
    const entity_id = existing.proforma.entity_id;
    const number = await nextNumber(entity_id, 'sales_order', fy);
    const row = { ...actor(), proforma_id: existing.proforma.id, entity_id, fy, number, buyer_po: buyerPo || null };
    await db().insert(salesOrder).values(row);
    await db().insert(shipment).values({ ...actor(), sales_order_id: row.id, entity_id, fy, number: await nextNumber(entity_id, 'shipment', fy) });
    await emit({ type: 'ord.sales_order.confirmed', aggregateType: 'ord.sales_order', aggregateId: row.id });
    return { number };
  }

  async savePacking(id: string, input: unknown) {
    const packed = SavePackingSchema.parse(input);
    await this.enquiry(id, true);
    const quote = await this.currentQuote(id);
    const shipping = quote ? (await this.fulfilment(quote.head.id))?.shipment : undefined;
    if (!shipping || !quote) throw conflict('Confirm the order before recording packing');
    if (shipping.version !== packed.expectedVersion) throw conflict('Packing changed. Reload its latest version.');
    const lines = inLineOrder(quote.current.snapshot.lines, packed.lines).map((line) => ({
      ...line, netKg: new Dec(line.netKg).toFixed(6), grossKg: new Dec(line.grossKg).toFixed(6), cbm: new Dec(line.cbm).toFixed(6),
    }));
    if (lines.some((line) => new Dec(line.grossKg).lt(line.netKg))) throw badRequest('Gross weight must be at least the net weight');
    const marks = packed.marks || null;
    if (shipping.packing && !packingChanges(shipping.packing, lines).length && marks === shipping.marks) return { version: shipping.version };
    const defaults = shipping.packing ?? await this.packingDefaults(quote.current.snapshot);
    const measured = !shipping.packing || packingChanges(shipping.packing, lines).length > 0;
    if (measured && (!defaults.length || defaults.length !== lines.length || packingChanges(defaults, lines).length) && !packed.reason) {
      throw badRequest('Enter a reason for packing measurements that differ from the defaults or previous version');
    }
    const next = modified(shipping.version);
    await db().update(shipment).set({ packing: lines, marks, packing_reason: packed.reason || (measured ? null : 'Shipping marks changed'), issue_job_id: null, ...next }).where(eq(shipment.id, shipping.id));
    await emit({ type: 'lgx.shipment.packing_updated', aggregateType: 'lgx.shipment', aggregateId: shipping.id, payload: { version: next.version } });
    return { version: next.version };
  }

  private async packingDefaults(snapshot: CommercialSnapshot): Promise<PackingLine[]> {
    const configs = await db().select({
      productId: sql<string>`${pack_config.product_id}`, packageType: sql<string>`${pack_config.package_type}`,
      unitsPerPack: sql<string>`${pack_config.units_per_pack}`, netPerPack: sql<string>`${pack_config.net_wt}`,
      tarePerPack: sql<string>`${pack_config.tare_wt}`, lengthCm: sql<string | null>`${pack_config.length_cm}`,
      widthCm: sql<string | null>`${pack_config.width_cm}`, heightCm: sql<string | null>`${pack_config.height_cm}`,
    }).from(pack_config).where(and(inArray(pack_config.product_id, snapshot.lines.map((line) => line.productId)), eq(pack_config.level, 'outer'), isNull(pack_config.archived_at)));
    return snapshot.lines.flatMap((line) => {
      const matches = configs.filter((c) => c.productId === line.productId);
      const c = matches[0];
      if (matches.length !== 1 || !c?.lengthCm || !c.widthCm || !c.heightCm) return [];
      const suggested = defaultPacking(line, { ...c, lengthCm: c.lengthCm, widthCm: c.widthCm, heightCm: c.heightCm });
      return suggested ? [suggested] : [];
    });
  }
}
