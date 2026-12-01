import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { QcHoldSchema, QcInspectionSchema, QcReleaseSchema, inspectionVerdict, type QcHoldRow, type QcInspectionRow } from '@jahaaz/shared';
import { ctx, db } from '../core/context';
import { conflict, notFound } from '../core/errors';
import { Can } from '../core/http';
import { emit } from '../core/platform';
import { uuidv7 } from '../core/util';
import { location, product, qcHold, qcInspection, stockEntry, uom, workOrder } from '../db/schema';
import { lockStock } from './inventory';

/** Balance covered by a hold: its batch, or every batch of the product at that location. */
const heldQty = sql<string>`trim_scale(coalesce((select sum(e.quantity) from inv.stock_entry e where e.product_id = ${qcHold.product_id}
  and e.location_id = ${qcHold.location_id} and (${qcHold.batch} is null or e.batch = ${qcHold.batch})), 0))::text`;

async function placeHold(productId: string, locationId: string, batch: string | null, reason: string, inspectionId: string | null) {
  const c = ctx();
  const id = uuidv7();
  await db().insert(qcHold).values({ id, tenant_id: c.tenantId!, product_id: productId, location_id: locationId, batch, reason, inspection_id: inspectionId, created_by: c.userId, updated_by: c.userId });
  await emit({ type: 'mfg.qc_hold.placed', aggregateType: 'mfg.qc_hold', aggregateId: id });
  return id;
}

/** Inspections (3.3.4) and QC holds (3.3.5, BR-15). A failed inspection holds the lot automatically. */
@Controller('v1/quality') @Can('production.read')
export class QualityController {
  @Get('inspections')
  async inspections(): Promise<QcInspectionRow[]> {
    // ponytail: latest 200, no paging; move to Register paging when a tenant passes that.
    const rows = await db().select({
      id: qcInspection.id, stage: qcInspection.stage, sku: sql<string>`${product.sku}`, description: sql<string>`${product.name}`, locationName: sql<string>`${location.name}`,
      batch: qcInspection.batch, lotSize: qcInspection.lot_size, sampleSize: qcInspection.sample_size, acceptNo: qcInspection.accept_no,
      critical: qcInspection.critical, major: qcInspection.major, minor: qcInspection.minor, result: qcInspection.result, reasons: qcInspection.reasons,
      workOrderNumber: workOrder.number, holdId: sql<string | null>`(select h.id from mfg.qc_hold h where h.inspection_id = ${qcInspection.id} limit 1)`,
      createdAt: qcInspection.created_at,
    }).from(qcInspection).innerJoin(product, eq(product.id, qcInspection.product_id)).innerJoin(location, eq(location.id, qcInspection.location_id))
      .leftJoin(workOrder, eq(workOrder.id, qcInspection.work_order_id)).orderBy(desc(qcInspection.created_at)).limit(200);
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  @Post('inspections') @Can('production.read', 'production.write')
  async inspect(@Body() body: unknown) {
    const input = QcInspectionSchema.parse(body);
    const verdict = inspectionVerdict({ accept: input.acceptNo, reject: input.acceptNo + 1 }, input);
    const c = ctx();
    const id = uuidv7();
    const batch = input.batch || null;
    await db().insert(qcInspection).values({
      id, tenant_id: c.tenantId!, stage: input.stage, product_id: input.productId, location_id: input.locationId, batch, work_order_id: input.workOrderId ?? null,
      lot_size: input.lotSize, sample_size: input.sampleSize, accept_no: input.acceptNo, critical: input.critical, major: input.major, minor: input.minor,
      result: verdict.result, reasons: verdict.reasons, note: input.note || null, created_by: c.userId, updated_by: c.userId,
    });
    const holdId = verdict.result === 'fail'
      ? await placeHold(input.productId, input.locationId, batch, `Failed ${input.stage.replace('_', '-')} inspection: ${verdict.reasons.join('; ')}`, id)
      : null;
    await emit({ type: verdict.result === 'pass' ? 'mfg.qc_inspection.passed' : 'mfg.qc_inspection.failed', aggregateType: 'mfg.qc_inspection', aggregateId: id });
    return { id, ...verdict, holdId };
  }

  @Get('holds')
  async holds(@Query() query: unknown): Promise<QcHoldRow[]> {
    const { status } = z.object({ status: z.enum(['active', 'released', 'rejected']).optional() }).parse(query);
    const rows = await db().select({
      id: qcHold.id, version: qcHold.version, sku: sql<string>`${product.sku}`, description: sql<string>`${product.name}`, unit: sql<string>`${uom.code}`,
      locationName: sql<string>`${location.name}`, batch: qcHold.batch, reason: qcHold.reason, status: qcHold.status, heldQty,
      decisionNote: qcHold.decision_note, decidedAt: qcHold.decided_at, createdAt: qcHold.created_at,
    }).from(qcHold).innerJoin(product, eq(product.id, qcHold.product_id)).innerJoin(uom, eq(uom.id, sql`${product.base_uom_id}`))
      .innerJoin(location, eq(location.id, qcHold.location_id)).where(status ? eq(qcHold.status, status) : undefined)
      .orderBy(sql`${qcHold.status} = 'active' desc`, desc(qcHold.created_at)).limit(200);
    return rows.map((r) => ({ ...r, decidedAt: r.decidedAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString() }));
  }

  @Post('holds') @Can('production.read', 'production.write')
  async hold(@Body() body: unknown) {
    const input = QcHoldSchema.parse(body);
    const batch = input.batch || null;
    const [dup] = await db().select({ id: qcHold.id }).from(qcHold).where(and(eq(qcHold.status, 'active'), eq(qcHold.product_id, input.productId),
      eq(qcHold.location_id, input.locationId), batch ? eq(qcHold.batch, batch) : sql`${qcHold.batch} is null`));
    if (dup) throw conflict('That stock is already on hold');
    return { id: await placeHold(input.productId, input.locationId, batch, input.reason, null) };
  }

  /** Release back to available stock, or reject: the held balance is written off by adjustment. */
  @Post('holds/:id/decision') @Can('production.read', 'production.write', 'inventory.write')
  async decide(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { version, decision, note } = QcReleaseSchema.parse(body);
    const [h] = await db().select().from(qcHold).where(eq(qcHold.id, id)).for('update');
    if (!h) throw notFound('QC hold');
    if (h.version !== version) throw conflict('This hold changed. Reload it before deciding.');
    if (h.status !== 'active') throw conflict(`This hold is already ${h.status}`);
    const c = ctx();
    let lotsWrittenOff = 0;
    if (decision === 'reject') {
      const lots = await db().execute<{ batch: string | null; qty: string }>(sql`
        select batch, sum(quantity)::text as qty from inv.stock_entry where product_id = ${h.product_id} and location_id = ${h.location_id}
          and (${h.batch}::text is null or batch = ${h.batch}) group by batch having sum(quantity) > 0`);
      for (const lot of lots.rows) await lockStock(h.product_id, h.location_id, lot.batch);
      if (lots.rows.length) {
        await db().insert(stockEntry).values(lots.rows.map((lot) => ({
          id: uuidv7(), tenant_id: c.tenantId!, product_id: h.product_id, location_id: h.location_id, batch: lot.batch, quantity: `-${lot.qty}`,
          kind: 'adjustment' as const, ref_type: 'mfg.qc_hold', ref_id: id, note: `QC reject: ${note}`, created_by: c.userId,
        })));
      }
      lotsWrittenOff = lots.rows.length;
    }
    const status = decision === 'release' ? 'released' as const : 'rejected' as const;
    await db().update(qcHold).set({ status, decision_note: note, decided_at: new Date(), decided_by: c.userId, version: version + 1, updated_by: c.userId, updated_at: new Date() })
      .where(eq(qcHold.id, id));
    await emit({ type: `mfg.qc_hold.${status}`, aggregateType: 'mfg.qc_hold', aggregateId: id });
    return { status, version: version + 1, lotsWrittenOff };
  }
}
