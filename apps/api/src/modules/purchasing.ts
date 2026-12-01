import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  PurchaseCommandSchema, purchaseTotals, SavePurchaseOrderSchema, type PurchaseOrderRow, type PurchaseOrderView, type PurchaseStatus,
} from '@jahaaz/shared';
import { can, ctx, db } from '../core/context';
import { badRequest, conflict, forbidden, notFound } from '../core/errors';
import { Can } from '../core/http';
import { nextNumber } from '../core/numbering';
import { emit } from '../core/platform';
import { fyOf, uuidv7 } from '../core/util';
import { buyer, legal_entity, location, opportunity, opportunityLine, party, product, purchaseOrder, purchaseOrderLine, salesOrder, proforma, quotation, uom } from '../db/schema';
import { receiptsOf, receivedByLine } from './inventory';
import { indiaDate } from './trade';
import { issuerOf } from './trade-documents';
import { renderPurchaseOrderPdf } from './trade-pdf';

const PAGE_SIZE = 30;
const ListQuery = z.object({
  q: z.string().trim().max(160).optional(),
  status: z.enum(['draft', 'approved', 'sent', 'closed', 'cancelled']).optional(),
  salesOrderId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

/** Allowed status moves; who may make them is checked separately. */
const MOVES: Record<'approve' | 'mark_sent' | 'close' | 'cancel', { from: PurchaseStatus[]; to: PurchaseStatus }> = {
  approve: { from: ['draft'], to: 'approved' },
  mark_sent: { from: ['approved'], to: 'sent' },
  close: { from: ['sent'], to: 'closed' },
  cancel: { from: ['draft', 'approved', 'sent'], to: 'cancelled' },
};

@Controller('v1/purchasing/orders') @Can('purchase.read')
export class PurchasingController {
  @Get()
  async list(@Query() query: unknown) {
    const { q, status, salesOrderId, page } = ListQuery.parse(query);
    const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : undefined;
    const where = and(
      status ? eq(purchaseOrder.status, status) : undefined,
      salesOrderId ? eq(purchaseOrder.sales_order_id, salesOrderId) : undefined,
      pattern ? or(ilike(purchaseOrder.number, pattern), ilike(sql`${party.legal_name}`, pattern), ilike(sql`coalesce(${salesOrder.number}, '')`, pattern)) : undefined,
    );
    const total = sql<string>`coalesce((select sum(round(l.quantity * l.unit_price, 2) + round(round(l.quantity * l.unit_price, 2) * l.gst_pct / 100, 2))
      from ord.purchase_order_line l where l.purchase_order_id = ${purchaseOrder.id}), 0)::numeric(18,2)::text`;
    const base = () => db().select({ n: count() }).from(purchaseOrder).innerJoin(party, eq(party.id, purchaseOrder.supplier_id))
      .leftJoin(salesOrder, eq(salesOrder.id, purchaseOrder.sales_order_id));
    const [rows, [{ n }]] = await Promise.all([
      db().select({
        id: purchaseOrder.id, number: purchaseOrder.number, status: purchaseOrder.status, supplierName: sql<string>`${party.legal_name}`,
        salesOrderNumber: salesOrder.number, expectedDate: purchaseOrder.expected_date, total, createdAt: purchaseOrder.created_at,
      }).from(purchaseOrder).innerJoin(party, eq(party.id, purchaseOrder.supplier_id))
        .leftJoin(salesOrder, eq(salesOrder.id, purchaseOrder.sales_order_id))
        .where(where).orderBy(desc(purchaseOrder.created_at), desc(purchaseOrder.id)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
      base().where(where),
    ]);
    const out: PurchaseOrderRow[] = rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
    return { rows: out, total: n, page, pageSize: PAGE_SIZE };
  }

  @Get(':id')
  view(@Param('id', ParseUUIDPipe) id: string): Promise<PurchaseOrderView> {
    return this.load(id);
  }

  @Post() @Can('purchase.read', 'purchase.write')
  async create(@Body() body: unknown) {
    const input = SavePurchaseOrderSchema.parse(body);
    if (input.expectedVersion !== 0) throw badRequest('A new purchase order starts at version 0');
    const units = await this.check(input);
    const c = ctx();
    const id = uuidv7();
    const fy = fyOf(indiaDate());
    const number = await nextNumber(input.entityId, 'purchase_order', fy);
    await db().insert(purchaseOrder).values({
      id, tenant_id: c.tenantId!, entity_id: input.entityId, supplier_id: input.supplierId, sales_order_id: input.salesOrderId || null,
      delivery_location_id: input.deliveryLocationId, fy, number, status: 'draft', expected_date: input.expectedDate,
      terms: input.terms || null, created_by: c.userId, updated_by: c.userId,
    });
    await this.writeLines(id, input.lines, units);
    await emit({ type: 'ord.purchase_order.created', aggregateType: 'ord.purchase_order', aggregateId: id });
    return { id, number };
  }

  @Put(':id') @Can('purchase.read', 'purchase.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = SavePurchaseOrderSchema.parse(body);
    const [current] = await db().select().from(purchaseOrder).where(eq(purchaseOrder.id, id)).for('update');
    if (!current) throw notFound('Purchase order');
    if (current.status !== 'draft') throw conflict('Only a draft purchase order can be edited. Cancel it and raise a new one.');
    if (current.version !== input.expectedVersion) throw conflict('This purchase order changed. Reload it before saving.');
    if (current.entity_id !== input.entityId) throw badRequest('The buying entity of a numbered purchase order cannot change');
    const units = await this.check(input);
    await db().update(purchaseOrder).set({
      supplier_id: input.supplierId, sales_order_id: input.salesOrderId || null, delivery_location_id: input.deliveryLocationId,
      expected_date: input.expectedDate, terms: input.terms || null, version: current.version + 1, updated_by: ctx().userId, updated_at: new Date(),
    }).where(eq(purchaseOrder.id, id));
    await db().delete(purchaseOrderLine).where(eq(purchaseOrderLine.purchase_order_id, id));
    await this.writeLines(id, input.lines, units);
    return { version: current.version + 1 };
  }

  @Post(':id/status') @Can('purchase.read')
  async status(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { action, version, reason } = PurchaseCommandSchema.parse(body);
    if (!can(action === 'approve' ? 'purchase.approve' : 'purchase.write')) throw forbidden();
    const [current] = await db().select().from(purchaseOrder).where(eq(purchaseOrder.id, id)).for('update');
    if (!current) throw notFound('Purchase order');
    if (current.version !== version) throw conflict('This purchase order changed. Reload it before saving.');
    const move = MOVES[action];
    if (!move.from.includes(current.status)) throw conflict(`A ${current.status} purchase order cannot be ${move.to}`);
    if (action === 'cancel' && !reason) throw badRequest('Give a reason for cancelling', { reason: 'Required' });
    await db().update(purchaseOrder).set({
      status: move.to, cancel_reason: action === 'cancel' ? reason! : current.cancel_reason,
      version: version + 1, updated_by: ctx().userId, updated_at: new Date(),
    }).where(eq(purchaseOrder.id, id));
    await emit({ type: `ord.purchase_order.${move.to}`, aggregateType: 'ord.purchase_order', aggregateId: id });
    return { status: move.to, version: version + 1 };
  }

  @Get(':id/pdf')
  async pdf(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const order = await this.load(id);
    if (order.status === 'draft') throw conflict('Approve the purchase order before sending it to the supplier');
    const bytes = await renderPurchaseOrderPdf(order, await this.parties(order), await issuerOf(order.entityId));
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    return new StreamableFile(bytes, { type: 'application/pdf', disposition: `attachment; filename="${order.number.replace(/[^a-z0-9_-]/gi, '-')}.pdf"` });
  }

  /** Validates the masters a purchase order points at; returns each product's base unit. */
  private async check(input: z.infer<typeof SavePurchaseOrderSchema>) {
    const [supplier] = await db().select({ kind: sql<string>`${party.kind}` }).from(party)
      .where(and(eq(party.id, input.supplierId), isNull(party.archived_at)));
    if (!supplier || !['supplier', 'job_worker'].includes(supplier.kind)) throw badRequest('Choose an active supplier or job worker', { supplierId: 'Not a supplier' });
    const [place] = await db().select({ entity: sql<string>`${location.legal_entity_id}` }).from(location)
      .where(and(eq(location.id, input.deliveryLocationId), isNull(location.archived_at)));
    if (!place || place.entity !== input.entityId) throw badRequest('Deliver to an active location of the buying entity', { deliveryLocationId: 'Wrong entity' });
    if (input.salesOrderId) {
      const [order] = await db().select({ id: salesOrder.id }).from(salesOrder).where(eq(salesOrder.id, input.salesOrderId));
      if (!order) throw badRequest('Link an existing sales order', { salesOrderId: 'Unknown sales order' });
    }
    const ids = [...new Set(input.lines.map((line) => line.productId))];
    const items = await db().select({ id: sql<string>`${product.id}`, unit: sql<string>`${product.base_uom_id}` }).from(product)
      .where(and(inArray(product.id, ids), isNull(product.archived_at)));
    if (items.length !== ids.length) throw badRequest('Choose active products from this workspace');
    return new Map(items.map((item) => [item.id, item.unit]));
  }

  private async writeLines(id: string, lines: z.infer<typeof SavePurchaseOrderSchema>['lines'], units: Map<string, string>) {
    const c = ctx();
    await db().insert(purchaseOrderLine).values(lines.map((line, index) => ({
      id: uuidv7(), tenant_id: c.tenantId!, purchase_order_id: id, line_no: index + 1, product_id: line.productId,
      uom_id: units.get(line.productId)!, quantity: line.quantity, unit_price: line.unitPrice, gst_pct: line.gstPct,
      created_by: c.userId, updated_by: c.userId,
    })));
  }

  private async load(id: string): Promise<PurchaseOrderView> {
    const [head] = await db().select({
      po: purchaseOrder, entityName: sql<string>`${legal_entity.legal_name}`, supplierName: sql<string>`${party.legal_name}`,
      supplierGstin: sql<string | null>`${party.gstin}`, deliveryLocation: sql<string>`${location.name}`,
      salesOrderNumber: salesOrder.number, enquiryId: quotation.opportunity_id,
    }).from(purchaseOrder)
      .innerJoin(legal_entity, eq(legal_entity.id, purchaseOrder.entity_id)).innerJoin(party, eq(party.id, purchaseOrder.supplier_id))
      .innerJoin(location, eq(location.id, purchaseOrder.delivery_location_id))
      .leftJoin(salesOrder, eq(salesOrder.id, purchaseOrder.sales_order_id))
      .leftJoin(proforma, eq(proforma.id, salesOrder.proforma_id)).leftJoin(quotation, eq(quotation.id, proforma.quotation_id))
      .where(eq(purchaseOrder.id, id));
    if (!head) throw notFound('Purchase order');
    const lines = await db().select({
      lineId: purchaseOrderLine.id, productId: purchaseOrderLine.product_id, quantity: purchaseOrderLine.quantity,
      unitPrice: purchaseOrderLine.unit_price, gstPct: sql<string>`trim_scale(${purchaseOrderLine.gst_pct})::text`,
      sku: sql<string>`${product.sku}`, description: sql<string>`${product.name}`, unit: sql<string>`${uom.code}`,
    }).from(purchaseOrderLine).innerJoin(product, eq(product.id, purchaseOrderLine.product_id)).innerJoin(uom, eq(uom.id, purchaseOrderLine.uom_id))
      .where(eq(purchaseOrderLine.purchase_order_id, id)).orderBy(asc(purchaseOrderLine.line_no));
    const totals = purchaseTotals(lines);
    const received = await receivedByLine(lines.map((line) => line.lineId));
    const { po } = head;
    return {
      id: po.id, version: po.version, number: po.number, status: po.status, entityId: po.entity_id, entityName: head.entityName,
      supplierId: po.supplier_id, supplierName: head.supplierName, supplierGstin: head.supplierGstin,
      salesOrder: po.sales_order_id && head.salesOrderNumber && head.enquiryId ? { id: po.sales_order_id, number: head.salesOrderNumber, enquiryId: head.enquiryId } : null,
      deliveryLocationId: po.delivery_location_id, deliveryLocation: head.deliveryLocation, expectedDate: po.expected_date,
      terms: po.terms, cancelReason: po.cancel_reason,
      lines: lines.map((line, i) => ({ ...line, ...totals.lines[i]!, receivedQty: received.get(line.lineId) ?? '0' })),
      taxable: totals.taxable, gst: totals.gst, total: totals.total, createdAt: po.created_at.toISOString(),
      receipts: await receiptsOf(id),
    };
  }

  /** Addresses for the PDF: buying entity and delivery location, supplier with GSTIN. */
  private async parties(order: PurchaseOrderView) {
    const [entity] = await db().select({ address: sql<string | null>`${legal_entity.address}`, iec: sql<string>`${legal_entity.iec}` }).from(legal_entity).where(eq(legal_entity.id, order.entityId));
    const [supplier] = await db().select({ address: sql<string | null>`${party.address}` }).from(party).where(eq(party.id, order.supplierId));
    const [place] = await db().select({ address: sql<string | null>`${location.address}` }).from(location).where(eq(location.id, order.deliveryLocationId));
    return { buyerAddress: entity?.address ?? '', iec: entity?.iec ?? '', supplierAddress: supplier?.address ?? '', deliveryAddress: place?.address ?? '' };
  }
}

/** Recent sales orders matching a number or buyer name, for pickers: no commercial fields. */
export async function salesOrderOptions(query: unknown) {
    const { q } = z.object({ q: z.string().trim().max(160).optional() }).parse(query);
    const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : undefined;
    return db().select({ id: salesOrder.id, number: salesOrder.number, buyerName: sql<string>`${buyer.legal_name}` }).from(salesOrder)
      .innerJoin(proforma, eq(proforma.id, salesOrder.proforma_id)).innerJoin(quotation, eq(quotation.id, proforma.quotation_id))
      .innerJoin(opportunity, eq(opportunity.id, quotation.opportunity_id)).innerJoin(buyer, eq(buyer.id, opportunity.buyer_id))
      .where(pattern ? or(ilike(salesOrder.number, pattern), ilike(sql`${buyer.legal_name}`, pattern)) : undefined)
      .orderBy(desc(salesOrder.created_at)).limit(30);
}

/** Sales orders as purchasing sees them: enough to link a PO and pre-fill its lines, nothing commercial. */
@Controller('v1/purchasing/sales-orders') @Can('purchase.read')
export class PurchasingSalesOrdersController {
  @Get()
  list(@Query() query: unknown) {
    return salesOrderOptions(query);
  }

  /** Products and quantities ordered by the buyer, to start a back-to-back purchase order. */
  @Get(':id/lines')
  async lines(@Param('id', ParseUUIDPipe) id: string) {
    const [order] = await db().select({ opportunityId: quotation.opportunity_id }).from(salesOrder)
      .innerJoin(proforma, eq(proforma.id, salesOrder.proforma_id)).innerJoin(quotation, eq(quotation.id, proforma.quotation_id))
      .where(eq(salesOrder.id, id));
    if (!order) throw notFound('Sales order');
    return db().select({
      productId: opportunityLine.product_id, quantity: sql<string>`trim_scale(${opportunityLine.quantity})::text`,
      sku: sql<string>`${product.sku}`, description: sql<string>`${product.name}`, unit: sql<string>`${uom.code}`,
    }).from(opportunityLine).innerJoin(product, eq(product.id, opportunityLine.product_id)).innerJoin(uom, eq(uom.id, opportunityLine.uom_id))
      .where(eq(opportunityLine.opportunity_id, order.opportunityId)).orderBy(asc(opportunityLine.line_no));
  }
}
