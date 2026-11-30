import { Controller, Get, Query } from '@nestjs/common';
import { and, count, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { OrderListRow, QuoteListRow } from '@jahaaz/shared';
import { ctx, db } from '../core/context';
import { Can } from '../core/http';
import { buyer, opportunity, proforma, quotation, quoteRevision, salesOrder, shipment } from '../db/schema';

const PAGE_SIZE = 30;
const ListQuery = z.object({
  q: z.string().trim().max(160).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

function filters(q: string | undefined, ...columns: SQL[]) {
  const c = ctx();
  const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : undefined;
  return and(
    c.scope === 'own' ? eq(buyer.owner_id, c.userId!) : undefined,
    pattern ? or(...columns.map((column) => ilike(column, pattern))) : undefined,
  );
}

/** Read-only registers over the Stage 2 chain; each row links to its enquiry workflow. */
@Controller('v1/sales') @Can('buyers.read', 'products.read')
export class SalesListsController {
  @Get('quotations')
  async quotations(@Query() query: unknown) {
    const { q, page } = ListQuery.parse(query);
    const where = filters(q, sql`${quotation.number}`, sql`${buyer.legal_name}`, sql`${opportunity.title}`);
    const from = () => db().select({ total: count() }).from(quotation)
      .innerJoin(opportunity, eq(opportunity.id, quotation.opportunity_id)).innerJoin(buyer, eq(buyer.id, opportunity.buyer_id));
    const [rows, [{ total }]] = await Promise.all([
      db().select({
        enquiryId: opportunity.id, enquiryTitle: opportunity.title, number: quotation.number, revision: quotation.revision,
        status: quotation.status, buyerName: sql<string>`${buyer.legal_name}`,
        total: sql<string>`${quoteRevision.snapshot}->>'total'`, currency: sql<string>`${quoteRevision.snapshot}->'currency'->>'code'`,
        validUntil: sql<string>`${quoteRevision.snapshot}->>'validUntil'`, updatedAt: quotation.updated_at,
      }).from(quotation)
        .innerJoin(quoteRevision, and(eq(quoteRevision.quotation_id, quotation.id), eq(quoteRevision.revision, quotation.revision)))
        .innerJoin(opportunity, eq(opportunity.id, quotation.opportunity_id)).innerJoin(buyer, eq(buyer.id, opportunity.buyer_id))
        .where(where).orderBy(desc(quotation.updated_at), desc(quotation.id)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
      from().where(where),
    ]);
    const out: QuoteListRow[] = rows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() }));
    return { rows: out, total, page, pageSize: PAGE_SIZE };
  }

  @Get('orders')
  async orders(@Query() query: unknown) {
    const { q, page } = ListQuery.parse(query);
    const where = filters(q, sql`${salesOrder.number}`, sql`${buyer.legal_name}`, sql`coalesce(${salesOrder.buyer_po}, '')`);
    const latestIssued = sql<number | null>`(select max(r.source_version) from doc.document d join doc.document_revision r on r.document_id = d.id where d.shipment_id = ${shipment.id})`;
    const base = () => db().select({ total: count() }).from(salesOrder)
      .innerJoin(proforma, eq(proforma.id, salesOrder.proforma_id)).innerJoin(quotation, eq(quotation.id, proforma.quotation_id))
      .innerJoin(opportunity, eq(opportunity.id, quotation.opportunity_id)).innerJoin(buyer, eq(buyer.id, opportunity.buyer_id));
    const [rows, [{ total }]] = await Promise.all([
      db().select({
        enquiryId: opportunity.id, number: salesOrder.number, buyerName: sql<string>`${buyer.legal_name}`, buyerPo: salesOrder.buyer_po,
        proformaNumber: proforma.number, total: sql<string>`${quoteRevision.snapshot}->>'total'`,
        currency: sql<string>`${quoteRevision.snapshot}->'currency'->>'code'`, shipmentNumber: shipment.number,
        shipmentVersion: shipment.version, issuedVersion: latestIssued,
        termsSet: sql<boolean>`${salesOrder.terms} is not null`,
        milestones: sql<number>`coalesce(jsonb_array_length(${salesOrder.payment_milestones}), 0)`,
        amendmentPending: sql<boolean>`${quotation.status} <> 'accepted'`, createdAt: salesOrder.created_at,
      }).from(salesOrder)
        .innerJoin(proforma, eq(proforma.id, salesOrder.proforma_id)).innerJoin(quotation, eq(quotation.id, proforma.quotation_id))
        .innerJoin(quoteRevision, eq(quoteRevision.id, proforma.quote_revision_id))
        .innerJoin(opportunity, eq(opportunity.id, quotation.opportunity_id)).innerJoin(buyer, eq(buyer.id, opportunity.buyer_id))
        .leftJoin(shipment, eq(shipment.sales_order_id, salesOrder.id))
        .where(where).orderBy(desc(salesOrder.created_at), desc(salesOrder.id)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
      base().where(where),
    ]);
    const out: OrderListRow[] = rows.map(({ shipmentVersion, issuedVersion, createdAt, ...row }) => ({
      ...row, createdAt: createdAt.toISOString(),
      documents: issuedVersion == null ? 'not_issued' : Number(issuedVersion) === shipmentVersion ? 'current' : 'stale',
    }));
    return { rows: out, total, page, pageSize: PAGE_SIZE };
  }
}
