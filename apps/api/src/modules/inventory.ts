import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { Dec, GoodsReceiptSchema, type GoodsReceiptView, type StockBalance } from '@jahaaz/shared';
import { ctx, db } from '../core/context';
import { badRequest, conflict, notFound } from '../core/errors';
import { Can } from '../core/http';
import { nextNumber } from '../core/numbering';
import { emit } from '../core/platform';
import { fyOf, uuidv7 } from '../core/util';
import { goodsReceipt, goodsReceiptLine, location, product, purchaseOrder, purchaseOrderLine, stockEntry, uom } from '../db/schema';

/** Quantity received so far per PO line (accepted and rejected alike count against the order). */
export async function receivedByLine(poLineIds: string[]) {
  if (!poLineIds.length) return new Map<string, string>();
  const rows = await db().select({ lineId: goodsReceiptLine.po_line_id, qty: sql<string>`sum(${goodsReceiptLine.received_qty})::text` })
    .from(goodsReceiptLine).where(inArray(goodsReceiptLine.po_line_id, poLineIds)).groupBy(goodsReceiptLine.po_line_id);
  return new Map(rows.map((row) => [row.lineId, row.qty]));
}

export async function receiptsOf(purchaseOrderId: string): Promise<GoodsReceiptView[]> {
  const heads = await db().select({
    id: goodsReceipt.id, number: goodsReceipt.number, receivedOn: goodsReceipt.received_on, supplierChallan: goodsReceipt.supplier_challan,
    locationName: sql<string>`${location.name}`, createdAt: goodsReceipt.created_at,
  }).from(goodsReceipt).innerJoin(location, eq(location.id, goodsReceipt.location_id))
    .where(eq(goodsReceipt.purchase_order_id, purchaseOrderId)).orderBy(asc(goodsReceipt.created_at));
  if (!heads.length) return [];
  const lines = await db().select({
    receiptId: goodsReceiptLine.goods_receipt_id, sku: sql<string>`${product.sku}`, unit: sql<string>`${uom.code}`,
    receivedQty: goodsReceiptLine.received_qty, acceptedQty: goodsReceiptLine.accepted_qty,
    rejectReason: goodsReceiptLine.reject_reason, batch: goodsReceiptLine.batch,
  }).from(goodsReceiptLine).innerJoin(product, eq(product.id, goodsReceiptLine.product_id)).innerJoin(uom, eq(uom.id, goodsReceiptLine.uom_id))
    .where(inArray(goodsReceiptLine.goods_receipt_id, heads.map((h) => h.id))).orderBy(asc(goodsReceiptLine.line_no));
  return heads.map((h) => ({
    ...h, createdAt: h.createdAt.toISOString(),
    lines: lines.filter((l) => l.receiptId === h.id).map(({ receiptId: _r, ...l }) => ({
      ...l, rejectedQty: new Dec(l.receivedQty).minus(l.acceptedQty).toFixed(6),
    })),
  }));
}

@Controller('v1/purchasing/orders/:id/receipts')
export class GoodsReceiptsController {
  /**
   * Records what arrived against a sent purchase order. Accepted quantity enters stock at the PO's delivery
   * location; rejects are recorded with a reason and never enter stock. Over-receipt is refused, and the PO
   * closes once every line is fully received.
   */
  @Post() @Can('purchase.read', 'inventory.write')
  async receive(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = GoodsReceiptSchema.parse(body);
    const [po] = await db().select().from(purchaseOrder).where(eq(purchaseOrder.id, id)).for('update');
    if (!po) throw notFound('Purchase order');
    if (po.status !== 'sent') throw conflict('Goods can be received only against a purchase order sent to the supplier');
    if (po.version !== input.poVersion) throw conflict('This purchase order changed. Reload it before receiving.');
    const poLines = await db().select().from(purchaseOrderLine).where(eq(purchaseOrderLine.purchase_order_id, id));
    const byId = new Map(poLines.map((line) => [line.id, line]));
    const already = await receivedByLine(poLines.map((line) => line.id));
    const lines = input.lines.filter((line) => /[1-9]/.test(line.receivedQty));
    for (const line of lines) {
      const ordered = byId.get(line.poLineId);
      if (!ordered) throw badRequest('Receive only lines of this purchase order');
      const open = new Dec(ordered.quantity).minus(already.get(line.poLineId) ?? '0');
      if (new Dec(line.receivedQty).gt(open)) throw badRequest(`Line ${ordered.line_no} has only ${open.toFixed(6).replace(/\.?0+$/, '')} left to receive`);
    }
    const c = ctx();
    const receiptId = uuidv7();
    const fy = fyOf(input.receivedOn);
    const number = await nextNumber(po.entity_id, 'grn', fy);
    const actor = { tenant_id: c.tenantId!, created_by: c.userId, updated_by: c.userId };
    await db().insert(goodsReceipt).values({
      ...actor, id: receiptId, entity_id: po.entity_id, purchase_order_id: id, location_id: po.delivery_location_id, fy, number,
      received_on: input.receivedOn, supplier_challan: input.supplierChallan || null,
    });
    await db().insert(goodsReceiptLine).values(lines.map((line, index) => {
      const ordered = byId.get(line.poLineId)!;
      return {
        ...actor, id: uuidv7(), goods_receipt_id: receiptId, line_no: index + 1, po_line_id: line.poLineId, product_id: ordered.product_id,
        uom_id: ordered.uom_id, received_qty: line.receivedQty, accepted_qty: line.acceptedQty,
        reject_reason: new Dec(line.acceptedQty).lt(line.receivedQty) ? line.rejectReason! : null, batch: line.batch || null,
      };
    }));
    const accepted = lines.filter((line) => /[1-9]/.test(line.acceptedQty));
    if (accepted.length) {
      await db().insert(stockEntry).values(accepted.map((line) => ({
        id: uuidv7(), tenant_id: c.tenantId!, product_id: byId.get(line.poLineId)!.product_id, location_id: po.delivery_location_id,
        batch: line.batch || null, quantity: line.acceptedQty, kind: 'receipt' as const, ref_type: 'inv.goods_receipt', ref_id: receiptId, created_by: c.userId,
      })));
    }
    const after = await receivedByLine(poLines.map((line) => line.id));
    const complete = poLines.every((line) => new Dec(after.get(line.id) ?? '0').gte(line.quantity));
    await db().update(purchaseOrder).set({
      status: complete ? 'closed' : po.status, version: po.version + 1, updated_by: c.userId, updated_at: new Date(),
    }).where(eq(purchaseOrder.id, id));
    await emit({ type: 'inv.goods_receipt.recorded', aggregateType: 'inv.goods_receipt', aggregateId: receiptId, payload: { purchaseOrderId: id } });
    return { id: receiptId, number, closed: complete };
  }
}

const StockQuery = z.object({ q: z.string().trim().max(160).optional(), locationId: z.uuid().optional() });

@Controller('v1/inventory') @Can('inventory.read')
export class InventoryController {
  /** Stock on hand per product, location and batch: the sum of the ledger, zero balances hidden. */
  @Get('stock')
  async stock(@Query() query: unknown): Promise<StockBalance[]> {
    const { q, locationId } = StockQuery.parse(query);
    const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : undefined;
    const quantity = sql<string>`trim_scale(sum(${stockEntry.quantity}))::text`;
    return db().select({
      productId: stockEntry.product_id, sku: sql<string>`${product.sku}`, description: sql<string>`${product.name}`, unit: sql<string>`${uom.code}`,
      locationId: stockEntry.location_id, locationName: sql<string>`${location.name}`, batch: stockEntry.batch, quantity,
    }).from(stockEntry).innerJoin(product, eq(product.id, stockEntry.product_id)).innerJoin(uom, eq(uom.id, sql`${product.base_uom_id}`))
      .innerJoin(location, eq(location.id, stockEntry.location_id))
      .where(and(locationId ? eq(stockEntry.location_id, locationId) : undefined,
        pattern ? or(ilike(sql`${product.sku}`, pattern), ilike(sql`${product.name}`, pattern)) : undefined))
      .groupBy(stockEntry.product_id, product.sku, product.name, uom.code, stockEntry.location_id, location.name, stockEntry.batch)
      .having(sql`sum(${stockEntry.quantity}) <> 0`)
      .orderBy(asc(sql`${product.sku}`), asc(sql`${location.name}`), desc(stockEntry.batch)).limit(500);
  }
}
