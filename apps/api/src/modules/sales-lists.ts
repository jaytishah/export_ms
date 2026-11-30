import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { and, count, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { BuyerDuplicates, BuyerTradeSummary, DocumentListRow, OrderListRow, QuoteListRow, SalesOverview } from '@jahaaz/shared';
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

  /** Home overview: what needs attention across visible quotes and orders, plus the weighted open pipeline. */
  @Get('overview')
  async overview(): Promise<SalesOverview> {
    const c = ctx();
    const own = c.scope === 'own' ? sql`and b.owner_id = ${c.userId}` : sql``;
    const pipeline = await db().execute<{ currency: string; open: string; weighted: string }>(sql`
      with deal as (
        select coalesce(r.snapshot->'currency'->>'code', cur.code) as currency,
               coalesce((r.snapshot->>'total')::numeric, o.estimate_value) as value,
               coalesce(st.probability_pct, first_open.probability_pct) as pct,
               coalesce(st.outcome, case when q.status = 'accepted' then 'won' else 'open' end) as outcome
        from sales.opportunity o
        join mdm.buyer b on b.id = o.buyer_id
        left join core.pipeline_stage st on st.id = o.stage_id and st.archived_at is null
        left join lateral (select probability_pct from core.pipeline_stage s where s.outcome = 'open' and s.archived_at is null
                           order by s.sort_order limit 1) first_open on true
        left join mdm.currency cur on cur.id = o.estimate_currency_id
        left join sales.quotation q on q.opportunity_id = o.id
        left join sales.quotation_revision r on r.quotation_id = q.id and r.revision = q.revision
        where true ${own})
      select currency, sum(value)::numeric(18,2)::text as open, sum(value * pct / 100)::numeric(18,2)::text as weighted
      from deal where outcome = 'open' and value is not null and currency is not null group by currency order by currency`);
    const today = sql`(now() at time zone 'Asia/Kolkata')::date`;
    const [quotes] = (await db().execute<{ awaiting: number; soon: number; expired: number }>(sql`
      select count(*) filter (where q.status = 'draft')::int as awaiting,
             count(*) filter (where q.status in ('approved', 'sent') and (r.snapshot->>'validUntil')::date between ${today} and ${today} + 7)::int as soon,
             count(*) filter (where q.status <> 'accepted' and (r.snapshot->>'validUntil')::date < ${today})::int as expired
      from sales.quotation q join sales.quotation_revision r on r.quotation_id = q.id and r.revision = q.revision
      join sales.opportunity o on o.id = q.opportunity_id join mdm.buyer b on b.id = o.buyer_id where true ${own}`)).rows;
    const [orders] = (await db().execute<{ terms: number; plan: number; not_issued: number; stale: number; amending: number }>(sql`
      with o as (
        select so.terms, so.payment_milestones, q.status, sh.version,
               (select max(dr.source_version) from doc.document d join doc.document_revision dr on dr.document_id = d.id where d.shipment_id = sh.id) as issued
        from ord.sales_order so join ord.proforma_invoice p on p.id = so.proforma_id join sales.quotation q on q.id = p.quotation_id
        join sales.opportunity op on op.id = q.opportunity_id join mdm.buyer b on b.id = op.buyer_id
        left join lgx.shipment sh on sh.sales_order_id = so.id where true ${own})
      select count(*) filter (where terms is null)::int as terms,
             count(*) filter (where coalesce(jsonb_array_length(payment_milestones), 0) = 0)::int as plan,
             count(*) filter (where issued is null)::int as not_issued,
             count(*) filter (where issued is not null and issued <> version)::int as stale,
             count(*) filter (where status <> 'accepted')::int as amending
      from o`)).rows;
    const stages = await db().execute<{ name: string; outcome: 'open' | 'won' | 'lost'; deals: number }>(sql`
      select s.name, s.outcome, count(d.id)::int as deals
      from core.pipeline_stage s
      left join (
        select o.id, coalesce(o.stage_id, (select f.id from core.pipeline_stage f where f.outcome = 'open' and f.archived_at is null
                                           order by f.sort_order limit 1)) as stage_id
        from sales.opportunity o join mdm.buyer b on b.id = o.buyer_id where true ${own}) d on d.stage_id = s.id
      where s.archived_at is null group by s.id order by s.sort_order`);
    const [quoteCounts] = (await db().execute<Record<'draft' | 'approved' | 'sent' | 'accepted', number>>(sql`
      select count(*) filter (where q.status = 'draft')::int as draft, count(*) filter (where q.status = 'approved')::int as approved,
             count(*) filter (where q.status = 'sent')::int as sent, count(*) filter (where q.status = 'accepted')::int as accepted
      from sales.quotation q join sales.opportunity o on o.id = q.opportunity_id join mdm.buyer b on b.id = o.buyer_id where true ${own}`)).rows;
    return {
      stages: stages.rows,
      quoteStatus: quoteCounts!,
      pipeline: pipeline.rows,
      quotes: { awaitingApproval: quotes!.awaiting, expiringSoon: quotes!.soon, expired: quotes!.expired },
      orders: {
        termsMissing: orders!.terms, noPaymentPlan: orders!.plan, documentsNotIssued: orders!.not_issued,
        documentsStale: orders!.stale, amendmentsPending: orders!.amending,
      },
    };
  }

  /**
   * Possible duplicate buyers before creating one (1.1.6): a similar legal name in the same country, or the same
   * website host. Sales staff limited to their own buyers see only a count of colleagues' matches.
   */
  @Get('buyers/duplicates')
  async duplicates(@Query() query: unknown): Promise<BuyerDuplicates> {
    const { name, countryId, website, excludeId } = z.object({
      name: z.string().trim().min(3).max(200), countryId: z.uuid().optional(), website: z.string().trim().max(300).optional(),
      excludeId: z.uuid().optional(),
    }).parse(query);
    const host = website ? website.replace(/^[a-z]+:\/\//i, '').replace(/^www\./i, '').split(/[/?#]/)[0]!.toLowerCase() : '';
    const c = ctx();
    const rows = (await db().execute<{ id: string; legal_name: string; country: string; owner_id: string | null; reason: 'similar name' | 'same website' }>(sql`
      select b.id, b.legal_name, co.name as country, b.owner_id,
             case when ${host} <> '' and lower(regexp_replace(regexp_replace(coalesce(b.website, ''), '^[a-zA-Z]+://', ''), '^www[.]', '')) like ${host + '%'}
                  then 'same website' else 'similar name' end as reason
      from mdm.buyer b join mdm.country co on co.id = b.country_id
      where b.archived_at is null and (${excludeId ?? null}::uuid is null or b.id <> ${excludeId ?? null}::uuid)
        and ((similarity(b.legal_name, ${name}) > 0.45 and (${countryId ?? null}::uuid is null or b.country_id = ${countryId ?? null}::uuid))
             or (${host} <> '' and lower(regexp_replace(regexp_replace(coalesce(b.website, ''), '^[a-zA-Z]+://', ''), '^www[.]', '')) like ${host + '%'}))
      order by similarity(b.legal_name, ${name}) desc limit 10`)).rows;
    const visible = (r: { owner_id: string | null }) => c.scope !== 'own' || r.owner_id === c.userId;
    return {
      matches: rows.filter(visible).map((r) => ({ id: r.id, legalName: r.legal_name, country: r.country, reason: r.reason })),
      hidden: rows.filter((r) => !visible(r)).length,
    };
  }

  /**
   * Document vault (4.1.5): every issued export document revision, newest shipment first and grouped by shipment,
   * with whether it is the latest revision and still matches the shipment.
   */
  @Get('documents')
  async documents(@Query() query: unknown) {
    const { q, page, buyerId } = ListQuery.parse(query);
    const c = ctx();
    const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null;
    const where = sql`where true
      ${c.scope === 'own' ? sql`and b.owner_id = ${c.userId}` : sql``}
      ${buyerId ? sql`and b.id = ${buyerId}` : sql``}
      ${pattern ? sql`and (d.number ilike ${pattern} or so.number ilike ${pattern} or sh.number ilike ${pattern} or b.legal_name ilike ${pattern})` : sql``}`;
    const from = sql`from doc.document_revision r
      join doc.document d on d.id = r.document_id
      join lgx.shipment sh on sh.id = d.shipment_id
      join ord.sales_order so on so.id = sh.sales_order_id
      join ord.proforma_invoice p on p.id = so.proforma_id
      join sales.quotation qt on qt.id = p.quotation_id
      join sales.opportunity o on o.id = qt.opportunity_id
      join mdm.buyer b on b.id = o.buyer_id`;
    const [rows, totals] = await Promise.all([
      db().execute<{ revision_id: string; enquiry_id: string; kind: DocumentListRow['kind']; number: string; revision: number; latest: boolean; current: boolean;
        shipment_number: string; order_number: string; buyer_name: string; issued_at: string }>(sql`
        select r.id as revision_id, o.id as enquiry_id, d.kind, d.number, r.revision,
               r.revision = (select max(r2.revision) from doc.document_revision r2 where r2.document_id = d.id) as latest,
               r.source_version = sh.version as current, sh.number as shipment_number, so.number as order_number,
               b.legal_name as buyer_name, r.created_at::text as issued_at
        ${from} ${where}
        order by sh.created_at desc, sh.id, d.kind, r.revision desc limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`),
      db().execute<{ total: number }>(sql`select count(*)::int as total ${from} ${where}`),
    ]);
    const out: DocumentListRow[] = rows.rows.map((r) => ({
      revisionId: r.revision_id, enquiryId: r.enquiry_id, kind: r.kind, number: r.number, revision: r.revision, latest: r.latest,
      current: r.current, shipmentNumber: r.shipment_number, orderNumber: r.order_number, buyerName: r.buyer_name, issuedAt: r.issued_at,
    }));
    return { rows: out, total: totals.rows[0]!.total, page, pageSize: PAGE_SIZE };
  }
}
