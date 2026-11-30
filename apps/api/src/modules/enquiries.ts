import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { and, count, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CreateEnquirySchema } from '@jahaaz/shared';
import { ctx, db } from '../core/context';
import { badRequest } from '../core/errors';
import { Can } from '../core/http';
import { emit } from '../core/platform';
import { uuidv7 } from '../core/util';
import { buyer, opportunity, opportunityLine, product, uom } from '../db/schema';
import { MastersService } from './masters';

const PAGE_SIZE = 30;
const ListQuery = z.object({
  q: z.string().trim().max(160).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

@Controller('v1/sales/enquiries')
export class EnquiriesController {
  constructor(private readonly masters: MastersService) {}

  @Get() @Can('buyers.read', 'products.read')
  async list(@Query() query: unknown) {
    const { q, page } = ListQuery.parse(query);
    const c = ctx();
    const buyerName = sql<string>`${buyer.legal_name}`;
    const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : undefined;
    const visible = and(
      c.scope === 'own' ? eq(buyer.owner_id, c.userId!) : undefined,
      pattern ? or(ilike(opportunity.title, pattern), ilike(buyerName, pattern)) : undefined,
    );
    const [rows, [{ total }]] = await Promise.all([
      db().select({
        id: opportunity.id, title: opportunity.title, buyerId: opportunity.buyer_id, buyerName,
        notes: opportunity.notes, createdAt: opportunity.created_at,
        // Progress along the trade chain, for the list's mini rail.
        quoteNumber: sql<string | null>`(select q.number from sales.quotation q where q.opportunity_id = ${opportunity.id})`,
        quoteStatus: sql<string | null>`(select q.status from sales.quotation q where q.opportunity_id = ${opportunity.id})`,
        orderNumber: sql<string | null>`(select so.number from sales.quotation q join ord.proforma_invoice p on p.quotation_id = q.id
          join ord.sales_order so on so.proforma_id = p.id where q.opportunity_id = ${opportunity.id})`,
        hasProforma: sql<boolean>`exists (select 1 from sales.quotation q join ord.proforma_invoice p on p.quotation_id = q.id where q.opportunity_id = ${opportunity.id})`,
        packed: sql<boolean>`exists (select 1 from sales.quotation q join ord.proforma_invoice p on p.quotation_id = q.id
          join ord.sales_order so on so.proforma_id = p.id join lgx.shipment sh on sh.sales_order_id = so.id
          where q.opportunity_id = ${opportunity.id} and sh.packing is not null)`,
        documents: sql<'none' | 'current' | 'stale'>`(select case when max(r.source_version) is null then 'none'
          when max(r.source_version) = max(sh.version) then 'current' else 'stale' end
          from sales.quotation q join ord.proforma_invoice p on p.quotation_id = q.id join ord.sales_order so on so.proforma_id = p.id
          join lgx.shipment sh on sh.sales_order_id = so.id left join doc.document d on d.shipment_id = sh.id
          left join doc.document_revision r on r.document_id = d.id where q.opportunity_id = ${opportunity.id})`,
      }).from(opportunity).innerJoin(buyer, eq(buyer.id, opportunity.buyer_id)).where(visible)
        .orderBy(desc(opportunity.created_at), desc(opportunity.id)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
      db().select({ total: count() }).from(opportunity).innerJoin(buyer, eq(buyer.id, opportunity.buyer_id)).where(visible),
    ]);
    const ids = rows.map((row) => row.id);
    const lines = ids.length ? await db().select({
      id: opportunityLine.id, enquiryId: opportunityLine.opportunity_id, quantity: opportunityLine.quantity,
      productName: sql<string>`${product.name}`, unit: sql<string>`${uom.code}`,
    }).from(opportunityLine)
      .innerJoin(product, eq(product.id, opportunityLine.product_id)).innerJoin(uom, eq(uom.id, opportunityLine.uom_id))
      .where(inArray(opportunityLine.opportunity_id, ids)).orderBy(opportunityLine.line_no) : [];
    return { rows: rows.map((row) => ({ ...row, lines: lines.filter((line) => line.enquiryId === row.id) })), total, page, pageSize: PAGE_SIZE };
  }

  @Post() @Can('buyers.read', 'buyers.write', 'products.read')
  async create(@Body() input: unknown) {
    const enquiry = CreateEnquirySchema.parse(input);
    const c = ctx();
    const customer = await this.masters.get('buyer', enquiry.buyerId);
    if (customer.archived_at) throw badRequest('Choose an active buyer');
    const itemIds = [...new Set(enquiry.lines.map((line) => line.productId))];
    const products = await db().select({ id: sql<string>`${product.id}`, unitId: sql<string>`${product.base_uom_id}` }).from(product)
      .where(and(inArray(product.id, itemIds), isNull(product.archived_at)));
    if (products.length !== itemIds.length) throw badRequest('Choose active products from this workspace');
    const units = new Map(products.map(({ id, unitId }) => [id, unitId]));
    const id = uuidv7();
    await db().insert(opportunity).values({
      id, tenant_id: c.tenantId!, buyer_id: customer.id, owner_id: (customer.owner_id as string | null) ?? c.userId!,
      title: enquiry.title, notes: enquiry.notes || null, created_by: c.userId, updated_by: c.userId,
    });
    await db().insert(opportunityLine).values(enquiry.lines.map((line, index) => ({
      id: uuidv7(), tenant_id: c.tenantId!, opportunity_id: id, line_no: index + 1,
      product_id: line.productId, uom_id: units.get(line.productId)!, quantity: line.quantity,
      created_by: c.userId, updated_by: c.userId,
    })));
    await emit({ type: 'sales.opportunity.created', aggregateType: 'sales.opportunity', aggregateId: id });
    return { id };
  }
}
