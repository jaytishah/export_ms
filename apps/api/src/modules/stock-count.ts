import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { Dec, OpenCountSchema, PostCountSchema, RecordCountSchema, countVariance, type StockCountRow, type StockCountView } from '@jahaaz/shared';
import { ctx, db } from '../core/context';
import { badRequest, conflict, notFound } from '../core/errors';
import { Can } from '../core/http';
import { emit } from '../core/platform';
import { uuidv7 } from '../core/util';
import { location, product, stockCount, stockCountLine, stockEntry, uom } from '../db/schema';
import { lockStock } from './inventory';

const trim = (v: Dec | string) => new Dec(v).toFixed(6).replace(/\.?0+$/, '') || '0';

/**
 * Count sheets (3.1.3). Opening a sheet freezes the book balance of each product and batch at the location; the
 * counter enters what is physically there; posting writes each difference as an adjustment. A variance beyond the
 * tolerance (or any variance on zero book) needs an approval note before it posts.
 */
@Controller('v1/inventory/counts') @Can('inventory.read')
export class StockCountsController {
  @Get()
  async list(): Promise<StockCountRow[]> {
    // ponytail: latest 100 sheets, no paging; move to Register paging when a tenant passes that.
    const rows = await db().select({
      id: stockCount.id, status: stockCount.status, locationName: sql<string>`${location.name}`,
      lines: sql<number>`(select count(*)::int from inv.stock_count_line l where l.count_id = ${stockCount.id})`,
      counted: sql<number>`(select count(*)::int from inv.stock_count_line l where l.count_id = ${stockCount.id} and l.counted_qty is not null)`,
      createdAt: stockCount.created_at, postedAt: stockCount.posted_at,
    }).from(stockCount).innerJoin(location, eq(location.id, stockCount.location_id)).orderBy(desc(stockCount.created_at)).limit(100);
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), postedAt: r.postedAt?.toISOString() ?? null }));
  }

  @Get(':id')
  view(@Param('id', ParseUUIDPipe) id: string): Promise<StockCountView> {
    return this.load(id);
  }

  /** Opens a sheet with every product and batch in stock at the location (or only the chosen products). */
  @Post() @Can('inventory.read', 'inventory.write')
  async open(@Body() body: unknown) {
    const input = OpenCountSchema.parse(body);
    const [place] = await db().select({ id: location.id }).from(location).where(and(eq(location.id, input.locationId), isNull(location.archived_at)));
    if (!place) throw badRequest('Choose an active location', { locationId: 'Unknown location' });
    const [busy] = await db().select({ id: stockCount.id }).from(stockCount).where(and(eq(stockCount.location_id, input.locationId), eq(stockCount.status, 'open')));
    if (busy) throw conflict('A count is already open at this location. Post or cancel it first.');
    const balances = await db().select({ productId: stockEntry.product_id, batch: stockEntry.batch, qty: sql<string>`sum(${stockEntry.quantity})::text` })
      .from(stockEntry).where(and(eq(stockEntry.location_id, input.locationId), input.productIds.length ? inArray(stockEntry.product_id, input.productIds) : undefined))
      .groupBy(stockEntry.product_id, stockEntry.batch).having(sql`sum(${stockEntry.quantity}) <> 0`);
    // Chosen products with no stock still get a line, so a find of unrecorded stock can be counted.
    const seen = new Set(balances.map((b) => b.productId));
    const lines = [...balances, ...input.productIds.filter((p) => !seen.has(p)).map((productId) => ({ productId, batch: null, qty: '0' }))];
    if (!lines.length) throw badRequest('Nothing is in stock there to count. Choose products to count instead.', { productIds: 'Nothing to count' });
    const c = ctx();
    const id = uuidv7();
    await db().insert(stockCount).values({ id, tenant_id: c.tenantId!, location_id: input.locationId, tolerance_pct: input.tolerancePct, note: input.note || null, created_by: c.userId, updated_by: c.userId });
    await db().insert(stockCountLine).values(lines.map((l) => ({
      id: uuidv7(), tenant_id: c.tenantId!, count_id: id, product_id: l.productId, batch: l.batch, book_qty: l.qty, created_by: c.userId, updated_by: c.userId,
    })));
    await emit({ type: 'inv.stock_count.opened', aggregateType: 'inv.stock_count', aggregateId: id });
    return { id, lines: lines.length };
  }

  /** Enters counted quantities (any subset; re-entering overwrites). */
  @Post(':id/lines') @Can('inventory.read', 'inventory.write')
  async record(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = RecordCountSchema.parse(body);
    await this.lock(id, input.version);
    const c = ctx();
    for (const l of input.lines) {
      const r = await db().update(stockCountLine).set({ counted_qty: l.countedQty, updated_by: c.userId, updated_at: new Date() })
        .where(and(eq(stockCountLine.id, l.lineId), eq(stockCountLine.count_id, id))).returning({ id: stockCountLine.id });
      if (!r.length) throw badRequest('A line is not on this count sheet', { lines: 'Unknown line' });
    }
    await this.bump(id, input.version);
    return { version: input.version + 1 };
  }

  /** Posts every counted line's difference as an adjustment. Uncounted lines are left as they are. */
  @Post(':id/post') @Can('inventory.read', 'inventory.write')
  async post(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = PostCountSchema.parse(body);
    const sheet = await this.lock(id, input.version);
    const view = await this.load(id);
    const counted = view.lines.filter((l) => l.countedQty !== null);
    if (!counted.length) throw badRequest('Enter at least one counted quantity before posting');
    if (counted.some((l) => l.needsApproval) && (input.approvalNote ?? '').length < 3) {
      throw badRequest('Some variances are beyond tolerance. Record who approved them and why.', { approvalNote: 'Approval needed' });
    }
    const c = ctx();
    // ponytail: variance is against the book frozen at opening; movements during the count would need a re-snapshot or a freeze on the location.
    const diffs = counted.filter((l) => !new Dec(l.variance!).isZero());
    for (const l of diffs) await lockStock(l.productId, sheet.location_id, l.batch);
    if (diffs.length) {
      await db().insert(stockEntry).values(diffs.map((l) => ({
        id: uuidv7(), tenant_id: c.tenantId!, product_id: l.productId, location_id: sheet.location_id, batch: l.batch, quantity: l.variance!,
        kind: 'adjustment' as const, ref_type: 'inv.stock_count', ref_id: id, note: `Count variance${l.needsApproval ? ' (approved)' : ''}`, created_by: c.userId,
      })));
    }
    await db().update(stockCount).set({
      status: 'posted', approval_note: input.approvalNote || null, posted_at: new Date(), posted_by: c.userId, version: input.version + 1, updated_by: c.userId, updated_at: new Date(),
    }).where(eq(stockCount.id, id));
    await emit({ type: 'inv.stock_count.posted', aggregateType: 'inv.stock_count', aggregateId: id });
    return { status: 'posted', adjustments: diffs.length, version: input.version + 1 };
  }

  @Post(':id/cancel') @Can('inventory.read', 'inventory.write')
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { version } = PostCountSchema.parse(body);
    await this.lock(id, version);
    await db().update(stockCount).set({ status: 'cancelled', version: version + 1, updated_by: ctx().userId, updated_at: new Date() }).where(eq(stockCount.id, id));
    return { status: 'cancelled', version: version + 1 };
  }

  private async lock(id: string, version: number) {
    const [sheet] = await db().select().from(stockCount).where(eq(stockCount.id, id)).for('update');
    if (!sheet) throw notFound('Count sheet');
    if (sheet.version !== version) throw conflict('This count sheet changed. Reload it before saving.');
    if (sheet.status !== 'open') throw conflict(`This count sheet is ${sheet.status}`);
    return sheet;
  }

  private async bump(id: string, version: number) {
    await db().update(stockCount).set({ version: version + 1, updated_by: ctx().userId, updated_at: new Date() }).where(eq(stockCount.id, id));
  }

  private async load(id: string): Promise<StockCountView> {
    const [h] = await db().select({ s: stockCount, locationName: sql<string>`${location.name}` }).from(stockCount)
      .innerJoin(location, eq(location.id, stockCount.location_id)).where(eq(stockCount.id, id));
    if (!h) throw notFound('Count sheet');
    const raw = await db().select({
      id: stockCountLine.id, productId: stockCountLine.product_id, sku: sql<string>`${product.sku}`, description: sql<string>`${product.name}`, unit: sql<string>`${uom.code}`,
      batch: stockCountLine.batch, bookQty: stockCountLine.book_qty, countedQty: stockCountLine.counted_qty,
    }).from(stockCountLine).innerJoin(product, eq(product.id, stockCountLine.product_id)).innerJoin(uom, eq(uom.id, sql`${product.base_uom_id}`))
      .where(eq(stockCountLine.count_id, id)).orderBy(asc(sql`${product.sku}`), asc(stockCountLine.batch));
    const counted = raw.filter((l) => l.countedQty !== null);
    const v = new Map(countVariance(counted.map((l) => ({ key: l.id, book: l.bookQty, counted: l.countedQty! })), h.s.tolerance_pct).map((x) => [x.key, x]));
    const lines = raw.map((l) => {
      const x = v.get(l.id);
      return {
        ...l, bookQty: trim(l.bookQty), countedQty: l.countedQty === null ? null : trim(l.countedQty),
        variance: x ? trim(x.variance) : null, variancePct: x?.variancePct ?? null, needsApproval: !!x?.needsApproval,
      };
    });
    const s = h.s;
    return {
      id, version: s.version, status: s.status, locationId: s.location_id, locationName: h.locationName, tolerancePct: trim(s.tolerance_pct),
      note: s.note, approvalNote: s.approval_note, postedAt: s.posted_at?.toISOString() ?? null, createdAt: s.created_at.toISOString(), lines,
      summary: { lines: lines.length, counted: counted.length, withVariance: lines.filter((l) => l.variance && l.variance !== '0').length, needApproval: lines.filter((l) => l.needsApproval).length },
    };
  }
}
