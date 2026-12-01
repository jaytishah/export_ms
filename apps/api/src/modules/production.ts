import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { aliasedTable, and, asc, count, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  Dec, MaterialIssueSchema, runMrp, trace as traceLots, type TraceEdge, ProductionReportSchema, SaveBomSchema, SaveWorkOrderSchema, WorkOrderCommandSchema, bomRequirements, explodeBom, yieldReport,
  type BomShape, type BomView, type WorkOrderRow, type WorkOrderStatus, type WorkOrderView,
} from '@jahaaz/shared';
import { ctx, db } from '../core/context';
import { badRequest, conflict, notFound } from '../core/errors';
import { Can } from '../core/http';
import { nextNumber } from '../core/numbering';
import { emit } from '../core/platform';
import { fyOf, uuidv7 } from '../core/util';
import { bom, bomLine, legal_entity, location, product, productionReport, salesOrder, stockEntry, uom, workOrder } from '../db/schema';
import { ensureAvailable, lockStock } from './inventory';
import { indiaDate } from './trade';

const trim = (v: string) => new Dec(v).toFixed(6).replace(/\.?0+$/, '') || '0';
const PAGE_SIZE = 30;

/** Active BOMs for every product, for multi-level explosion and cycle checks. */
export async function activeBoms(): Promise<Map<string, BomShape & { id: string }>> {
  const heads = await db().select().from(bom).where(eq(bom.status, 'active'));
  if (!heads.length) return new Map();
  const lines = await db().select().from(bomLine).where(inArray(bomLine.bom_id, heads.map((h) => h.id))).orderBy(asc(bomLine.line_no));
  return new Map(heads.map((h) => [h.product_id, {
    id: h.id, outputQty: h.output_qty, scrapPct: h.scrap_pct,
    lines: lines.filter((l) => l.bom_id === h.id).map((l) => ({ componentId: l.component_id, quantity: l.quantity, scrapPct: l.scrap_pct })),
  }]));
}

async function loadBom(id: string): Promise<BomView> {
  const [h] = await db().select({
    id: bom.id, productId: bom.product_id, sku: sql<string>`${product.sku}`, description: sql<string>`${product.name}`, unit: sql<string>`${uom.code}`,
    version: bom.bom_version, status: bom.status, outputQty: sql<string>`trim_scale(${bom.output_qty})::text`, scrapPct: sql<string>`trim_scale(${bom.scrap_pct})::text`,
    note: bom.note, createdAt: bom.created_at,
  }).from(bom).innerJoin(product, eq(product.id, bom.product_id)).innerJoin(uom, eq(uom.id, sql`${product.base_uom_id}`)).where(eq(bom.id, id));
  if (!h) throw notFound('Bill of materials');
  const sub = aliasedTable(product, 'substitute');
  const lines = await db().select({
    componentId: bomLine.component_id, sku: sql<string>`${product.sku}`, description: sql<string>`${product.name}`, unit: sql<string>`${uom.code}`,
    quantity: sql<string>`trim_scale(${bomLine.quantity})::text`, scrapPct: sql<string>`trim_scale(${bomLine.scrap_pct})::text`,
    substituteId: bomLine.substitute_id, substituteSku: sql<string | null>`${sub.sku}`,
    hasBom: sql<boolean>`exists (select 1 from mfg.bom b where b.product_id = ${bomLine.component_id} and b.status = 'active')`,
  }).from(bomLine).innerJoin(product, eq(product.id, bomLine.component_id)).innerJoin(uom, eq(uom.id, sql`${product.base_uom_id}`))
    .leftJoin(sub, eq(sub.id, bomLine.substitute_id)).where(eq(bomLine.bom_id, id)).orderBy(asc(bomLine.line_no));
  return { ...h, createdAt: h.createdAt.toISOString(), lines };
}

@Controller('v1/production/boms') @Can('production.read')
export class BomsController {
  /** Every version of every BOM (or one product's), newest first. */
  @Get()
  async list(@Query() query: unknown) {
    const { productId, q } = z.object({ productId: z.uuid().optional(), q: z.string().trim().max(160).optional() }).parse(query);
    const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : undefined;
    const rows = await db().select({
      id: bom.id, productId: bom.product_id, sku: sql<string>`${product.sku}`, description: sql<string>`${product.name}`,
      version: bom.bom_version, status: bom.status, outputQty: sql<string>`trim_scale(${bom.output_qty})::text`,
      components: sql<number>`(select count(*)::int from mfg.bom_line l where l.bom_id = ${bom.id})`, createdAt: bom.created_at,
    }).from(bom).innerJoin(product, eq(product.id, bom.product_id))
      .where(and(productId ? eq(bom.product_id, productId) : undefined,
        pattern ? or(ilike(sql`${product.sku}`, pattern), ilike(sql`${product.name}`, pattern)) : undefined))
      .orderBy(asc(sql`${product.sku}`), desc(bom.bom_version)).limit(500);
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  @Get(':id')
  view(@Param('id', ParseUUIDPipe) id: string) {
    return loadBom(id);
  }

  /** Multi-level explosion of the active BOM for a quantity: bought-in totals and sub-assemblies to make first. */
  @Get(':id/explode')
  async explode(@Param('id', ParseUUIDPipe) id: string, @Query() query: unknown) {
    const { qty } = z.object({ qty: z.string().regex(/^\d{1,12}(\.\d{1,6})?$/).default('1') }).parse(query);
    const view = await loadBom(id);
    const boms = await activeBoms();
    boms.set(view.productId, { id, outputQty: view.outputQty, scrapPct: view.scrapPct, lines: view.lines });
    let out: ReturnType<typeof explodeBom>;
    try {
      out = explodeBom(view.productId, qty, (p) => boms.get(p));
    } catch (e) {
      throw conflict((e as Error).message);
    }
    const ids = [...out.bought, ...out.made].map((x) => x.productId);
    const names = ids.length ? await db().select({ id: product.id, sku: sql<string>`${product.sku}`, description: sql<string>`${product.name}`, unit: sql<string>`${uom.code}` })
      .from(product).innerJoin(uom, eq(uom.id, sql`${product.base_uom_id}`)).where(inArray(product.id, ids)) : [];
    const info = new Map(names.map((n) => [n.id, n]));
    const named = (rows: { productId: string; quantity: string }[]) => rows.map((r) => ({ ...r, sku: info.get(r.productId)?.sku ?? '', description: info.get(r.productId)?.description ?? '', unit: info.get(r.productId)?.unit ?? '' }));
    return { bought: named(out.bought), made: named(out.made) };
  }

  /** Saves a new draft version. Earlier versions are never edited, so past work orders stay reproducible. */
  @Post() @Can('production.read', 'production.write')
  async create(@Body() body: unknown) {
    const input = SaveBomSchema.parse(body);
    const ids = [input.productId, ...input.lines.flatMap((l) => [l.componentId, l.substituteId || null]).filter(Boolean) as string[]];
    const found = await db().select({ id: product.id }).from(product).where(and(inArray(product.id, ids), isNull(product.archived_at)));
    if (found.length !== new Set(ids).size) throw badRequest('Choose active products only', { lines: 'Unknown or archived product' });
    await db().execute(sql`select pg_advisory_xact_lock(hashtext(${`bom:${input.productId}`}))`);
    const [{ next }] = await db().select({ next: sql<number>`coalesce(max(${bom.bom_version}), 0)::int + 1` }).from(bom).where(eq(bom.product_id, input.productId));
    const c = ctx();
    const id = uuidv7();
    const actor = { tenant_id: c.tenantId!, created_by: c.userId, updated_by: c.userId };
    await db().insert(bom).values({ ...actor, id, product_id: input.productId, bom_version: next!, output_qty: input.outputQty, scrap_pct: input.scrapPct, note: input.note || null });
    await db().insert(bomLine).values(input.lines.map((l, i) => ({
      ...actor, id: uuidv7(), bom_id: id, line_no: i + 1, component_id: l.componentId, quantity: l.quantity, scrap_pct: l.scrapPct, substitute_id: l.substituteId || null,
    })));
    await emit({ type: 'mfg.bom.created', aggregateType: 'mfg.bom', aggregateId: id });
    return { id, version: next };
  }

  /** Makes this version the one new work orders use; the previous active version is superseded. Refuses cycles. */
  @Post(':id/activate') @Can('production.read', 'production.write')
  async activate(@Param('id', ParseUUIDPipe) id: string) {
    const [current] = await db().select().from(bom).where(eq(bom.id, id)).for('update');
    if (!current) throw notFound('Bill of materials');
    if (current.status !== 'draft') throw conflict('Only a draft BOM version can be activated');
    const view = await loadBom(id);
    const boms = await activeBoms();
    boms.set(current.product_id, { id, outputQty: view.outputQty, scrapPct: view.scrapPct, lines: view.lines });
    try {
      explodeBom(current.product_id, '1', (p) => boms.get(p));
    } catch (e) {
      throw conflict(`${(e as Error).message}. Change the components so no product uses itself.`);
    }
    const c = ctx();
    await db().update(bom).set({ status: 'superseded', updated_by: c.userId, updated_at: new Date(), version: sql`${bom.version} + 1` })
      .where(and(eq(bom.product_id, current.product_id), eq(bom.status, 'active')));
    await db().update(bom).set({ status: 'active', activated_at: new Date(), updated_by: c.userId, updated_at: new Date(), version: current.version + 1 }).where(eq(bom.id, id));
    await emit({ type: 'mfg.bom.activated', aggregateType: 'mfg.bom', aggregateId: id });
    return { id, status: 'active' };
  }
}

const ListQuery = z.object({
  q: z.string().trim().max(160).optional(),
  status: z.enum(['draft', 'released', 'completed', 'cancelled']).optional(),
  salesOrderId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

@Controller('v1/production/work-orders') @Can('production.read')
export class WorkOrdersController {
  @Get()
  async list(@Query() query: unknown) {
    const { q, status, salesOrderId, page } = ListQuery.parse(query);
    const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : undefined;
    const where = and(
      status ? eq(workOrder.status, status) : undefined,
      salesOrderId ? eq(workOrder.sales_order_id, salesOrderId) : undefined,
      pattern ? or(ilike(workOrder.number, pattern), ilike(sql`${product.sku}`, pattern), ilike(sql`${product.name}`, pattern)) : undefined,
    );
    const produced = sql<string>`trim_scale(coalesce((select sum(r.produced_qty) from mfg.production_report r where r.work_order_id = ${workOrder.id}), 0))::text`;
    const [rows, [{ n }]] = await Promise.all([
      db().select({
        id: workOrder.id, number: workOrder.number, status: workOrder.status, sku: sql<string>`${product.sku}`, description: sql<string>`${product.name}`,
        plannedQty: sql<string>`trim_scale(${workOrder.planned_qty})::text`, producedQty: produced, dueOn: workOrder.due_on,
        locationName: sql<string>`${location.name}`, salesOrderNumber: salesOrder.number,
      }).from(workOrder).innerJoin(product, eq(product.id, workOrder.product_id)).innerJoin(location, eq(location.id, workOrder.location_id))
        .leftJoin(salesOrder, eq(salesOrder.id, workOrder.sales_order_id))
        .where(where).orderBy(desc(workOrder.created_at), desc(workOrder.id)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
      db().select({ n: count() }).from(workOrder).innerJoin(product, eq(product.id, workOrder.product_id)).where(where),
    ]);
    return { rows: rows as WorkOrderRow[], total: n, page, pageSize: PAGE_SIZE };
  }

  @Get(':id')
  view(@Param('id', ParseUUIDPipe) id: string): Promise<WorkOrderView> {
    return this.load(id);
  }

  /** Creates a draft against the product's active BOM, numbered from the entity's work-order series. */
  @Post() @Can('production.read', 'production.write')
  async create(@Body() body: unknown) {
    const input = SaveWorkOrderSchema.parse(body);
    const [[entity], [plant], [active]] = await Promise.all([
      db().select({ id: legal_entity.id }).from(legal_entity).where(eq(legal_entity.id, input.entityId)),
      db().select({ id: location.id }).from(location).where(and(eq(location.id, input.locationId), isNull(location.archived_at))),
      db().select({ id: bom.id }).from(bom).where(and(eq(bom.product_id, input.productId), eq(bom.status, 'active'))),
    ]);
    if (!entity) throw badRequest('Choose the producing entity', { entityId: 'Unknown entity' });
    if (!plant) throw badRequest('Choose an active plant', { locationId: 'Unknown location' });
    if (!active) throw badRequest('This product has no active bill of materials. Create and activate one first.', { productId: 'No active BOM' });
    if (input.salesOrderId) {
      const [so] = await db().select({ id: salesOrder.id }).from(salesOrder).where(eq(salesOrder.id, input.salesOrderId));
      if (!so) throw badRequest('Choose a sales order', { salesOrderId: 'Unknown sales order' });
    }
    const c = ctx();
    const id = uuidv7();
    const fy = fyOf(indiaDate());
    const number = await nextNumber(input.entityId, 'work_order', fy);
    await db().insert(workOrder).values({
      id, tenant_id: c.tenantId!, entity_id: input.entityId, fy, number, product_id: input.productId, bom_id: active.id,
      location_id: input.locationId, sales_order_id: input.salesOrderId || null, planned_qty: input.plannedQty, due_on: input.dueOn,
      note: input.note || null, created_by: c.userId, updated_by: c.userId,
    });
    await emit({ type: 'mfg.work_order.created', aggregateType: 'mfg.work_order', aggregateId: id });
    return { id, number };
  }

  /** Release to the floor, or cancel (only while no material has been issued and no output reported). */
  @Post(':id/status') @Can('production.read', 'production.write')
  async status(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { action, version, reason } = WorkOrderCommandSchema.parse(body);
    const current = await this.lock(id, version);
    const c = ctx();
    if (action === 'release') {
      if (current.status !== 'draft') throw conflict('Only a draft work order can be released');
      await db().update(workOrder).set({ status: 'released', released_at: new Date(), version: version + 1, updated_by: c.userId, updated_at: new Date() }).where(eq(workOrder.id, id));
      await emit({ type: 'mfg.work_order.released', aggregateType: 'mfg.work_order', aggregateId: id });
      return { status: 'released', version: version + 1 };
    }
    if (current.status !== 'draft' && current.status !== 'released') throw conflict(`A ${current.status} work order cannot be cancelled`);
    const [moved] = await db().select({ n: count() }).from(stockEntry).where(and(eq(stockEntry.ref_type, 'mfg.work_order'), eq(stockEntry.ref_id, id)));
    if (moved!.n > 0) throw conflict('Material has been issued or output reported. Return the material by stock adjustment before cancelling, or complete the work order.');
    await db().update(workOrder).set({ status: 'cancelled', cancel_reason: reason!, version: version + 1, updated_by: c.userId, updated_at: new Date() }).where(eq(workOrder.id, id));
    await emit({ type: 'mfg.work_order.cancelled', aggregateType: 'mfg.work_order', aggregateId: id });
    return { status: 'cancelled', version: version + 1 };
  }

  /**
   * Issues material from the plant to a released work order. Only BOM components (or their named substitutes)
   * may be issued; each draws down available stock at the plant under the same lock as other moves.
   */
  @Post(':id/issues') @Can('production.read', 'production.write', 'inventory.write')
  async issue(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = MaterialIssueSchema.parse(body);
    const current = await this.lock(id, input.version);
    if (current.status !== 'released') throw conflict('Material can be issued only to a released work order');
    const lines = await db().select().from(bomLine).where(eq(bomLine.bom_id, current.bom_id));
    const allowed = new Set(lines.flatMap((l) => [l.component_id, l.substitute_id].filter(Boolean) as string[]));
    for (const line of input.lines) if (!allowed.has(line.productId)) throw badRequest('Issue only components of this work order\'s BOM or their substitutes', { lines: 'Not in the BOM' });
    const c = ctx();
    for (const line of input.lines) {
      const batch = line.batch || null;
      await lockStock(line.productId, current.location_id, batch);
      await ensureAvailable(line.productId, current.location_id, batch, line.quantity);
    }
    await db().insert(stockEntry).values(input.lines.map((line) => ({
      id: uuidv7(), tenant_id: c.tenantId!, product_id: line.productId, location_id: current.location_id, batch: line.batch || null,
      quantity: `-${line.quantity}`, kind: 'issue' as const, ref_type: 'mfg.work_order', ref_id: id, note: `Issued to ${current.number}`, created_by: c.userId,
    })));
    await this.bump(id, input.version);
    await emit({ type: 'mfg.work_order.material_issued', aggregateType: 'mfg.work_order', aggregateId: id });
    return { version: input.version + 1 };
  }

  /** Reports good output (into stock at the plant) and scrap (with a reason); can complete the work order. */
  @Post(':id/reports') @Can('production.read', 'production.write', 'inventory.write')
  async report(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = ProductionReportSchema.parse(body);
    const current = await this.lock(id, input.version);
    if (current.status !== 'released') throw conflict('Output can be reported only on a released work order');
    const c = ctx();
    const reportId = uuidv7();
    await db().insert(productionReport).values({
      id: reportId, tenant_id: c.tenantId!, work_order_id: id, produced_qty: input.producedQty, scrap_qty: input.scrapQty,
      batch: input.batch || null, scrap_reason: /[1-9]/.test(input.scrapQty) ? input.scrapReason! : null, created_by: c.userId, updated_by: c.userId,
    });
    if (/[1-9]/.test(input.producedQty)) {
      await db().insert(stockEntry).values({
        id: uuidv7(), tenant_id: c.tenantId!, product_id: current.product_id, location_id: current.location_id, batch: input.batch || null,
        quantity: input.producedQty, kind: 'production', ref_type: 'mfg.work_order', ref_id: id, note: `Output of ${current.number}`, created_by: c.userId,
      });
    }
    await db().update(workOrder).set({
      status: input.complete ? 'completed' : 'released', completed_at: input.complete ? new Date() : null,
      version: input.version + 1, updated_by: c.userId, updated_at: new Date(),
    }).where(eq(workOrder.id, id));
    await emit({ type: input.complete ? 'mfg.work_order.completed' : 'mfg.work_order.output_reported', aggregateType: 'mfg.work_order', aggregateId: id });
    return { id: reportId, version: input.version + 1, status: (input.complete ? 'completed' : 'released') as WorkOrderStatus };
  }

  private async lock(id: string, version: number) {
    const [current] = await db().select().from(workOrder).where(eq(workOrder.id, id)).for('update');
    if (!current) throw notFound('Work order');
    if (current.version !== version) throw conflict('This work order changed. Reload it before saving.');
    return current;
  }

  private async bump(id: string, version: number) {
    await db().update(workOrder).set({ version: version + 1, updated_by: ctx().userId, updated_at: new Date() }).where(eq(workOrder.id, id));
  }

  private async load(id: string): Promise<WorkOrderView> {
    const [h] = await db().select({
      wo: workOrder, sku: sql<string>`${product.sku}`, description: sql<string>`${product.name}`, unit: sql<string>`${uom.code}`,
      locationName: sql<string>`${location.name}`, bomVersion: bom.bom_version, salesOrderNumber: salesOrder.number,
      bomOutput: bom.output_qty, bomScrap: bom.scrap_pct,
    }).from(workOrder).innerJoin(product, eq(product.id, workOrder.product_id)).innerJoin(uom, eq(uom.id, sql`${product.base_uom_id}`))
      .innerJoin(location, eq(location.id, workOrder.location_id)).innerJoin(bom, eq(bom.id, workOrder.bom_id))
      .leftJoin(salesOrder, eq(salesOrder.id, workOrder.sales_order_id)).where(eq(workOrder.id, id));
    if (!h) throw notFound('Work order');
    const wo = h.wo;
    const lines = await db().select().from(bomLine).where(eq(bomLine.bom_id, wo.bom_id)).orderBy(asc(bomLine.line_no));
    const required = bomRequirements({ outputQty: h.bomOutput, scrapPct: h.bomScrap, lines: lines.map((l) => ({ componentId: l.component_id, quantity: l.quantity, scrapPct: l.scrap_pct })) }, wo.planned_qty);
    const issuedRows = await db().select({ productId: stockEntry.product_id, qty: sql<string>`(-sum(${stockEntry.quantity}))::text` }).from(stockEntry)
      .where(and(eq(stockEntry.ref_type, 'mfg.work_order'), eq(stockEntry.ref_id, id), eq(stockEntry.kind, 'issue'))).groupBy(stockEntry.product_id);
    const issued = new Map(issuedRows.map((r) => [r.productId, r.qty]));
    const comps = await db().select({ id: product.id, sku: sql<string>`${product.sku}`, name: sql<string>`${product.name}`, unit: sql<string>`${uom.code}` })
      .from(product).innerJoin(uom, eq(uom.id, sql`${product.base_uom_id}`)).where(inArray(product.id, lines.map((l) => l.component_id)));
    const info = new Map(comps.map((p) => [p.id, p]));
    const materials = lines.map((l, i) => {
      // Substitute issues count toward the component they stand in for.
      const got = new Dec(issued.get(l.component_id) ?? '0').plus(l.substitute_id ? issued.get(l.substitute_id) ?? '0' : '0');
      const need = required[i]!.quantity;
      const short = new Dec(need).minus(got);
      const p = info.get(l.component_id)!;
      return { productId: l.component_id, sku: p.sku, description: p.name, unit: p.unit, requiredQty: need, issuedQty: trim(got.toString()), shortQty: short.gt(0) ? trim(short.toString()) : '0' };
    });
    const reports = await db().select({
      id: productionReport.id, producedQty: sql<string>`trim_scale(${productionReport.produced_qty})::text`, scrapQty: sql<string>`trim_scale(${productionReport.scrap_qty})::text`,
      batch: productionReport.batch, scrapReason: productionReport.scrap_reason,
      createdBy: sql<string | null>`(select u.name from core."user" u where u.id = ${productionReport.created_by})`, createdAt: productionReport.created_at,
    }).from(productionReport).where(eq(productionReport.work_order_id, id)).orderBy(asc(productionReport.created_at));
    const producedQty = trim(Dec.sum(new Dec(0), ...reports.map((r) => new Dec(r.producedQty))).toString());
    const scrapQty = trim(Dec.sum(new Dec(0), ...reports.map((r) => new Dec(r.scrapQty))).toString());
    return {
      id, version: wo.version, number: wo.number, status: wo.status, entityId: wo.entity_id, productId: wo.product_id, sku: h.sku, description: h.description, unit: h.unit,
      bomId: wo.bom_id, bomVersion: h.bomVersion, locationId: wo.location_id, locationName: h.locationName, plannedQty: trim(wo.planned_qty),
      producedQty, scrapQty, dueOn: wo.due_on, note: wo.note, cancelReason: wo.cancel_reason,
      salesOrder: wo.sales_order_id ? { id: wo.sales_order_id, number: h.salesOrderNumber! } : null,
      materials, reports: reports.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      yield: yieldReport(wo.planned_qty, producedQty, scrapQty), createdAt: wo.created_at.toISOString(),
    };
  }
}


/**
 * MRP run (3.2.1): demand is open sales-order lines (order quantity less stock already reserved for that order) on
 * orders not yet stuffed, due on the order's latest shipment date (or today + 30); supply is free stock, open PO
 * balance and open work-order balance. Nothing is written: the planner turns lines into POs and work orders.
 */
@Controller('v1/production/mrp') @Can('production.read')
export class MrpController {
  @Get()
  async run(@Query() query: unknown) {
    // ponytail: one make/buy lead time for every product; add per-product lead times to the product master when planners need them.
    const { makeDays, buyDays } = z.object({ makeDays: z.coerce.number().int().min(0).max(365).default(7), buyDays: z.coerce.number().int().min(0).max(365).default(14) }).parse(query);
    const today = indiaDate();
    const fallbackDue = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10);
    const [orders, stock, onPo, onWo, products, boms] = await Promise.all([
      db().execute<{ id: string; number: string; latest: string | null; lines: { productId: string; quantity: string }[]; reserved: Record<string, string> | null }>(sql`
        select so.id, so.number, so.terms->>'latestShipment' as latest, r.snapshot->'lines' as lines,
               (select jsonb_object_agg(x.product_id, x.qty) from (select product_id, sum(quantity)::text as qty from inv.stock_reservation
                  where sales_order_id = so.id and released_at is null group by product_id) x) as reserved
        from ord.sales_order so join ord.proforma_invoice p on p.id = so.proforma_id join sales.quotation_revision r on r.id = p.quote_revision_id
        left join lgx.shipment s on s.sales_order_id = so.id
        where s.id is null or s.state in ('planned', 'booked', 'ready')`),
      db().execute<{ product_id: string; qty: string }>(sql`
        select e.product_id, (sum(e.quantity) - coalesce((select sum(r.quantity) from inv.stock_reservation r where r.product_id = e.product_id and r.released_at is null), 0))::text as qty
        from inv.stock_entry e group by e.product_id`),
      db().execute<{ product_id: string; qty: string }>(sql`
        select l.product_id, greatest(sum(l.quantity - coalesce((select sum(g.received_qty) from inv.goods_receipt_line g where g.po_line_id = l.id), 0)), 0)::text as qty
        from ord.purchase_order_line l join ord.purchase_order po on po.id = l.purchase_order_id
        where po.status in ('draft', 'approved', 'sent') group by l.product_id`),
      db().execute<{ product_id: string; qty: string }>(sql`
        select w.product_id, greatest(sum(w.planned_qty - coalesce((select sum(r.produced_qty) from mfg.production_report r where r.work_order_id = w.id), 0)), 0)::text as qty
        from mfg.work_order w where w.status in ('draft', 'released') group by w.product_id`),
      db().select({ id: product.id, sku: sql<string>`${product.sku}`, name: sql<string>`${product.name}`, unit: sql<string>`${uom.code}`, moq: sql<string | null>`trim_scale(${product.reorder_qty})::text` })
        .from(product).innerJoin(uom, eq(uom.id, sql`${product.base_uom_id}`)),
      activeBoms(),
    ]);
    const demands = orders.rows.flatMap((o) => o.lines.map((l) => {
      const open = new Dec(l.quantity).minus(o.reserved?.[l.productId] ?? '0');
      return { productId: l.productId, quantity: trim(open.toString()), dueOn: o.latest ?? fallbackDue, ref: o.number };
    }).filter((d) => new Dec(d.quantity).gt(0)));
    const onOrder: Record<string, string> = {};
    for (const r of [...onPo.rows, ...onWo.rows]) onOrder[r.product_id] = new Dec(onOrder[r.product_id] ?? '0').plus(r.qty).toString();
    const info = new Map(products.map((p) => [p.id, p]));
    const planned = runMrp({
      demands, onHand: Object.fromEntries(stock.rows.map((r) => [r.product_id, r.qty])), onOrder, bomOf: (id) => boms.get(id),
      leadTimeDays: Object.fromEntries(products.map((p) => [p.id, boms.has(p.id) ? makeDays : buyDays])),
      moq: Object.fromEntries(products.filter((p) => p.moq).map((p) => [p.id, p.moq!])), today,
    });
    return {
      today, makeDays, buyDays, demandLines: demands.length,
      planned: planned.map((o) => ({ ...o, sku: info.get(o.productId)?.sku, description: info.get(o.productId)?.name, unit: info.get(o.productId)?.unit }))
        .sort((a, b) => a.startBy.localeCompare(b.startBy) || a.level - b.level),
    };
  }
}

/**
 * Lot genealogy (3.1.4): edges from the stock ledger. Supplier → lot on receipt, issued lot → produced lot on a
 * work order, lot → sales order where stock of that batch is reserved. Nodes are `SKU:batch`.
 */
@Controller('v1/production/trace') @Can('production.read')
export class TraceController {
  @Get()
  async trace(@Query() query: unknown) {
    const { sku, batch, direction } = z.object({ sku: z.string().trim().min(1).max(60), batch: z.string().trim().min(1).max(60), direction: z.enum(['forward', 'backward']).default('forward') }).parse(query);
    const edges = await db().execute<TraceEdge & Record<string, unknown>>(sql`
      select 'party:' || pt.legal_name as "from", p.sku || ':' || e.batch as "to", 'receipt' as kind, g.number as ref
      from inv.stock_entry e join inv.goods_receipt g on g.id = e.ref_id join ord.purchase_order po on po.id = g.purchase_order_id
      join mdm.party pt on pt.id = po.supplier_id join mdm.product p on p.id = e.product_id
      where e.kind = 'receipt' and e.batch is not null
      union
      select ip.sku || ':' || i.batch, op.sku || ':' || o.batch, 'consumed', w.number
      from inv.stock_entry i join inv.stock_entry o on o.ref_id = i.ref_id and o.kind = 'production' and o.batch is not null
      join mfg.work_order w on w.id = i.ref_id join mdm.product ip on ip.id = i.product_id join mdm.product op on op.id = o.product_id
      where i.kind = 'issue' and i.ref_type = 'mfg.work_order' and i.batch is not null
      union
      select p.sku || ':' || r.batch, 'order:' || so.number, 'shipped', so.number
      from inv.stock_reservation r join ord.sales_order so on so.id = r.sales_order_id join mdm.product p on p.id = r.product_id
      where r.batch is not null`);
    return { start: `${sku}:${batch}`, direction, ...traceLots(edges.rows, `${sku}:${batch}`, direction) };
  }
}
