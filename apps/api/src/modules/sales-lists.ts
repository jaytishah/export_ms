import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { and, count, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { BuyerTradeSummary, OrderListRow, QuoteListRow } from '@jahaaz/shared';
import { ctx, db } from '../core/context';
import { notFound } from '../core/errors';
import { Can } from '../core/http';
import { buyer, opportunity, proforma, quotation, quoteRevision, salesOrder, shipment } from '../db/schema';

const PAGE_SIZE = 30;
const ListQuery = z.object({
  q: z.string().trim().max(160).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  buyerId: z.uuid().optional(),
});

function filters(q: string | undefined, buyerId: string | undefined, ...columns: SQL[]) {
  const c = ctx();
  const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : undefined;
  return and(
    c.scope === 'own' ? eq(buyer.owner_id, c.userId!) : undefined,
    buyerId ? eq(buyer.id, buyerId) : undefined,
    pattern ? or(...columns.map((column) => ilike(column, pattern))) : undefined,
  );
}

/** Read-only registers over the Stage 2 chain; each row links to its enquiry workflow. */
@Controller('v1/sales') @Can('buyers.read', 'products.read')
export class SalesListsController {
  @Get('quotations')
  async quotations(@Query() query: unknown) {
    const { q, page, buyerId } = ListQuery.parse(query);
    const where = filters(q, buyerId, sql`${quotation.number}`, sql`${buyer.legal_name}`, sql`${opportunity.title}`);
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
    const { q, page, buyerId } = ListQuery.parse(query);
    const where = filters(q, buyerId, sql`${salesOrder.number}`, sql`${buyer.legal_name}`, sql`coalesce(${salesOrder.buyer_po}, '')`);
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

  /** Buyer 360 headline: pipeline, quotes and order value per currency for one visible buyer. */
  @Get('buyers/:id/summary')
  async buyerSummary(@Param('id', ParseUUIDPipe) id: string): Promise<BuyerTradeSummary> {
    const visible = filters(undefined, id);
    const [found] = await db().select({ id: buyer.id }).from(buyer).where(visible);
    if (!found) throw notFound('Buyer');
    const result = await db().execute<{ enquiries: number; open_quotes: number; orders: number; last_order: string | null }>(sql`
      select
        (select count(*)::int from sales.opportunity o where o.buyer_id = ${id}) as enquiries,
        (select count(*)::int from sales.quotation q join sales.opportunity o on o.id = q.opportunity_id
          where o.buyer_id = ${id} and q.status <> 'accepted') as open_quotes,
        (select count(*)::int from ord.sales_order so join ord.proforma_invoice p on p.id = so.proforma_id
          join sales.quotation q on q.id = p.quotation_id join sales.opportunity o on o.id = q.opportunity_id where o.buyer_id = ${id}) as orders,
        (select max(so.created_at)::text from ord.sales_order so join ord.proforma_invoice p on p.id = so.proforma_id
          join sales.quotation q on q.id = p.quotation_id join sales.opportunity o on o.id = q.opportunity_id where o.buyer_id = ${id}) as last_order`);
    const values = await db().execute<{ currency: string; total: string }>(sql`
      select r.snapshot->'currency'->>'code' as currency, sum((r.snapshot->>'total')::numeric)::text as total
      from ord.sales_order so join ord.proforma_invoice p on p.id = so.proforma_id
      join sales.quotation_revision r on r.id = p.quote_revision_id
      join sales.quotation q on q.id = p.quotation_id join sales.opportunity o on o.id = q.opportunity_id
      where o.buyer_id = ${id} group by 1 order by 1`);
    const row = result.rows[0]!;
    return {
      enquiries: row.enquiries, openQuotes: row.open_quotes, orders: row.orders, lastOrderAt: row.last_order,
      orderValue: values.rows.map((v) => ({ currency: v.currency, total: v.total })),
    };
  }
}
