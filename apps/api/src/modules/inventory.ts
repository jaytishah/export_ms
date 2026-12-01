import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { Dec, GoodsReceiptSchema, StockAdjustmentSchema, StockTransferSchema, type GoodsReceiptView, type ReorderSuggestion, type StockBalance, type StockMovement } from '@jahaaz/shared';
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

  /**
   * Replenishment suggestions (3.1.6, 3.1.7): products with a reorder level whose stock on hand across every
   * location plus quantity still open on draft, approved or sent purchase orders is below that level. The
   * suggestion tops up to the level and never goes below the product's usual reorder quantity.
   */
  @Get('reorder')
  async reorder(): Promise<ReorderSuggestion[]> {
    const rows = await db().execute<{ product_id: string; sku: string; name: string; unit: string; on_hand: string; on_order: string; reorder_level: string; reorder_qty: string | null }>(sql`
      with stock as (select product_id, sum(quantity) as qty from inv.stock_entry group by product_id),
      ordered as (
        select l.product_id, sum(l.quantity - coalesce((select sum(g.received_qty) from inv.goods_receipt_line g where g.po_line_id = l.id), 0)) as qty
        from ord.purchase_order_line l join ord.purchase_order po on po.id = l.purchase_order_id
        where po.status in ('draft', 'approved', 'sent') group by l.product_id)
      select p.id as product_id, p.sku, p.name, u.code as unit,
             trim_scale(coalesce(s.qty, 0))::text as on_hand, trim_scale(greatest(coalesce(o.qty, 0), 0))::text as on_order,
             trim_scale(p.reorder_level)::text as reorder_level, trim_scale(p.reorder_qty)::text as reorder_qty
      from mdm.product p join mdm.uom u on u.id = p.base_uom_id
      left join stock s on s.product_id = p.id left join ordered o on o.product_id = p.id
      where p.archived_at is null and p.reorder_level is not null
        and coalesce(s.qty, 0) + greatest(coalesce(o.qty, 0), 0) < p.reorder_level
      order by p.sku limit 500`);
    return rows.rows.map((r) => {
      const gap = new Dec(r.reorder_level).minus(r.on_hand).minus(r.on_order);
      const suggested = r.reorder_qty && new Dec(r.reorder_qty).gt(gap) ? new Dec(r.reorder_qty) : gap;
      return {
        productId: r.product_id, sku: r.sku, description: r.name, unit: r.unit, onHand: r.on_hand, onOrder: r.on_order,
        reorderLevel: r.reorder_level, suggestedQty: suggested.toFixed(6).replace(/\.?0+$/, ''),
      };
    });
  }
}

/** Stock moves other than receipts: adjustments (with a reason) and transfers between locations (3.1.2). */
@Controller('v1/inventory')
export class StockMovesController {
  @Post('adjustments') @Can('inventory.read', 'inventory.write')
  async adjust(@Body() body: unknown) {
    const input = StockAdjustmentSchema.parse(body);
    await checkPlace(input.productId, [input.locationId]);
    const batch = input.batch || null;
    await lockStock(input.productId, input.locationId, batch);
    if (new Dec(input.quantity).lt(0)) await ensureAvailable(input.productId, input.locationId, batch, new Dec(input.quantity).abs().toFixed(6));
    const ref = uuidv7();
    await db().insert(stockEntry).values(entry(input.productId, input.locationId, batch, input.quantity, 'adjustment', 'inv.adjustment', ref, input.reason));
    await emit({ type: 'inv.stock.adjusted', aggregateType: 'inv.adjustment', aggregateId: ref });
    return { id: ref };
  }

  @Post('transfers') @Can('inventory.read', 'inventory.write')
  async transfer(@Body() body: unknown) {
    const input = StockTransferSchema.parse(body);
    await checkPlace(input.productId, [input.fromLocationId, input.toLocationId]);
    const batch = input.batch || null;
    await lockStock(input.productId, input.fromLocationId, batch);
    await ensureAvailable(input.productId, input.fromLocationId, batch, input.quantity);
    const ref = uuidv7();
    const note = input.note || null;
    await db().insert(stockEntry).values([
      entry(input.productId, input.fromLocationId, batch, `-${input.quantity}`, 'transfer', 'inv.transfer', ref, note),
      entry(input.productId, input.toLocationId, batch, input.quantity, 'transfer', 'inv.transfer', ref, note),
    ]);
    await emit({ type: 'inv.stock.transferred', aggregateType: 'inv.transfer', aggregateId: ref });
    return { id: ref };
  }

  /** Every ledger entry for a product (optionally one location), newest first, with who and why. */
  @Get('movements') @Can('inventory.read')
  async movements(@Query() query: unknown): Promise<StockMovement[]> {
    const { productId, locationId } = z.object({ productId: z.uuid(), locationId: z.uuid().optional() }).parse(query);
    const rows = await db().select({
      id: stockEntry.id, kind: stockEntry.kind, quantity: sql<string>`trim_scale(${stockEntry.quantity})::text`, batch: stockEntry.batch,
      locationName: sql<string>`${location.name}`, note: stockEntry.note, refType: stockEntry.ref_type,
      reference: sql<string | null>`(select g.number from inv.goods_receipt g where g.id = ${stockEntry.ref_id})`,
      createdBy: sql<string | null>`(select u.name from core."user" u where u.id = ${stockEntry.created_by})`, createdAt: stockEntry.created_at,
    }).from(stockEntry).innerJoin(location, eq(location.id, stockEntry.location_id))
      .where(and(eq(stockEntry.product_id, productId), locationId ? eq(stockEntry.location_id, locationId) : undefined))
      .orderBy(desc(stockEntry.created_at), desc(stockEntry.id)).limit(200);
    return rows.map(({ refType: _r, ...row }) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }
}

function entry(productId: string, locationId: string, batch: string | null, quantity: string, kind: 'adjustment' | 'transfer', refType: string, refId: string, note: string | null) {
  const c = ctx();
  return { id: uuidv7(), tenant_id: c.tenantId!, product_id: productId, location_id: locationId, batch, quantity, kind, ref_type: refType, ref_id: refId, note, created_by: c.userId };
}

/** Serialises moves of one product at one location so two people cannot both take the last stock. */
async function lockStock(productId: string, locationId: string, batch: string | null) {
  await db().execute(sql`select pg_advisory_xact_lock(hashtext(${`${productId}:${locationId}:${batch ?? ''}`}))`);
}

async function ensureAvailable(productId: string, locationId: string, batch: string | null, needed: string) {
  const [row] = await db().select({ qty: sql<string>`coalesce(sum(${stockEntry.quantity}), 0)::text` }).from(stockEntry)
    .where(and(eq(stockEntry.product_id, productId), eq(stockEntry.location_id, locationId), batch ? eq(stockEntry.batch, batch) : isNull(stockEntry.batch)));
  if (new Dec(row!.qty).lt(needed)) throw badRequest(`Only ${new Dec(row!.qty).toFixed(6).replace(/\.?0+$/, '')} in stock there${batch ? ` for batch ${batch}` : ''}`, { quantity: 'Not enough stock' });
}

async function checkPlace(productId: string, locationIds: string[]) {
  const [item] = await db().select({ id: product.id }).from(product).where(and(eq(product.id, productId), isNull(product.archived_at)));
  if (!item) throw badRequest('Choose an active product', { productId: 'Unknown product' });
  const places = await db().select({ id: location.id }).from(location).where(and(inArray(location.id, locationIds), isNull(location.archived_at)));
  if (places.length !== new Set(locationIds).size) throw badRequest('Choose active locations', { locationId: 'Unknown location' });
}
