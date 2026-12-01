import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { aliasedTable, and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  Dec, JobWorkReceiveSchema, JobWorkSendSchema, SaveJobWorkSchema, jobWorkDueOn, jobWorkReconciliation,
  type JobWorkMovement, type JobWorkRow, type JobWorkView,
} from '@jahaaz/shared';
import { ctx, db } from '../core/context';
import { badRequest, conflict, notFound } from '../core/errors';
import { Can } from '../core/http';
import { nextNumber } from '../core/numbering';
import { emit } from '../core/platform';
import { fyOf, uuidv7 } from '../core/util';
import { jobWork, jobWorkMovement, legal_entity, location, party, product, stockEntry, uom } from '../db/schema';
import { ensureAvailable, lockStock } from './inventory';
import { indiaDate } from './trade';

const trim = (v: Dec | string) => new Dec(v).toFixed(6).replace(/\.?0+$/, '') || '0';
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

function totalsOf(moves: { kind: string; quantity: string }[]) {
  const sum = (k: string) => trim(moves.filter((m) => m.kind === k).reduce((s, m) => s.plus(m.quantity), new Dec(0)));
  return { sent: sum('sent'), processedReturned: sum('processed'), unprocessedReturned: sum('unprocessed'), wastage: sum('wastage') };
}

/**
 * Job work (3.3.1–3.3.3): challans out to a job worker, processed and unprocessed returns in, wastage, the
 * material reconciliation (ITC-04 working) and the s.143 return clock per challan (SAMPLE rule).
 */
@Controller('v1/production/job-work') @Can('production.read')
export class JobWorkController {
  @Get()
  async list(@Query() query: unknown): Promise<JobWorkRow[]> {
    const { status } = z.object({ status: z.enum(['open', 'closed']).optional() }).parse(query);
    const out = aliasedTable(product, 'output');
    // ponytail: latest 200, no paging; switch to Register paging when a tenant passes that.
    const rows = await db().select({
      id: jobWork.id, number: jobWork.number, status: jobWork.status, partyName: sql<string>`${party.legal_name}`, process: jobWork.process,
      inputSku: sql<string>`${product.sku}`, outputSku: sql<string>`${out.sku}`,
      sent: sql<string>`trim_scale(coalesce((select sum(m.quantity) from mfg.job_work_movement m where m.job_work_id = ${jobWork.id} and m.kind = 'sent'), 0))::text`,
      processedReturned: sql<string>`trim_scale(coalesce((select sum(m.quantity) from mfg.job_work_movement m where m.job_work_id = ${jobWork.id} and m.kind = 'processed'), 0))::text`,
      nextDue: sql<string | null>`(select min(m.due_on)::text from mfg.job_work_movement m where m.job_work_id = ${jobWork.id} and m.kind = 'sent')`,
    }).from(jobWork).innerJoin(party, eq(party.id, jobWork.party_id)).innerJoin(product, eq(product.id, jobWork.input_product_id))
      .innerJoin(out, eq(out.id, jobWork.output_product_id)).where(status ? eq(jobWork.status, status) : undefined)
      .orderBy(desc(jobWork.created_at)).limit(200);
    return rows.map((r) => ({ ...r, nextDue: r.status === 'open' ? r.nextDue : null }));
  }

  @Get(':id')
  view(@Param('id', ParseUUIDPipe) id: string): Promise<JobWorkView> {
    return this.load(id);
  }

  @Post() @Can('production.read', 'production.write')
  async create(@Body() body: unknown) {
    const input = SaveJobWorkSchema.parse(body);
    const [[entity], [worker], [place]] = await Promise.all([
      db().select({ id: legal_entity.id }).from(legal_entity).where(eq(legal_entity.id, input.entityId)),
      db().select({ kind: sql<string>`${party.kind}` }).from(party).where(and(eq(party.id, input.partyId), isNull(party.archived_at))),
      db().select({ id: location.id }).from(location).where(and(eq(location.id, input.locationId), isNull(location.archived_at))),
    ]);
    if (!entity) throw badRequest('Choose the company', { entityId: 'Unknown entity' });
    if (!worker || worker.kind !== 'job_worker') throw badRequest('Choose a partner set up as a job worker', { partyId: 'Not a job worker' });
    if (!place) throw badRequest('Choose an active location', { locationId: 'Unknown location' });
    const c = ctx();
    const id = uuidv7();
    const fy = fyOf(indiaDate());
    const number = await nextNumber(input.entityId, 'job_work', fy);
    await db().insert(jobWork).values({
      id, tenant_id: c.tenantId!, entity_id: input.entityId, fy, number, party_id: input.partyId, process: input.process,
      input_product_id: input.inputProductId, output_product_id: input.outputProductId, location_id: input.locationId, goods_kind: input.goodsKind,
      yield_pct: input.yieldPct, allowed_wastage_pct: input.allowedWastagePct, rate_per_unit: input.ratePerUnit, note: input.note || null,
      created_by: c.userId, updated_by: c.userId,
    });
    await emit({ type: 'mfg.job_work.created', aggregateType: 'mfg.job_work', aggregateId: id });
    return { id, number };
  }

  /** Sends material on a numbered challan: stock leaves the location and the return clock starts. */
  @Post(':id/send') @Can('production.read', 'production.write', 'inventory.write')
  async send(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = JobWorkSendSchema.parse(body);
    const jw = await this.lock(id, input.version);
    if (input.sentOn > indiaDate()) throw badRequest('A challan cannot be dated in the future', { sentOn: 'Future date' });
    const batch = input.batch || null;
    await lockStock(jw.input_product_id, jw.location_id, batch);
    await ensureAvailable(jw.input_product_id, jw.location_id, batch, input.quantity);
    const [{ n }] = (await db().execute<{ n: number }>(sql`select count(*)::int as n from mfg.job_work_movement where job_work_id = ${id} and kind = 'sent'`)).rows as [{ n: number }];
    const challan = `${jw.number}/${n + 1}`;
    const c = ctx();
    await db().insert(jobWorkMovement).values({
      id: uuidv7(), tenant_id: c.tenantId!, job_work_id: id, kind: 'sent', quantity: input.quantity, batch, challan,
      moved_on: input.sentOn, due_on: jobWorkDueOn(input.sentOn, jw.goods_kind), created_by: c.userId, updated_by: c.userId,
    });
    await db().insert(stockEntry).values({
      id: uuidv7(), tenant_id: c.tenantId!, product_id: jw.input_product_id, location_id: jw.location_id, batch, quantity: `-${input.quantity}`,
      kind: 'job_work', ref_type: 'mfg.job_work', ref_id: id, note: `Challan ${challan}${input.vehicle ? ` · ${input.vehicle}` : ''}`, created_by: c.userId,
    });
    await this.bump(id, input.version);
    await emit({ type: 'mfg.job_work.sent', aggregateType: 'mfg.job_work', aggregateId: id });
    return { challan, version: input.version + 1 };
  }

  /** Records a return: processed goods and unprocessed material come back into stock; wastage is recorded only. */
  @Post(':id/receive') @Can('production.read', 'production.write', 'inventory.write')
  async receive(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = JobWorkReceiveSchema.parse(body);
    const jw = await this.lock(id, input.version);
    const moves = await db().select({ kind: jobWorkMovement.kind, quantity: jobWorkMovement.quantity }).from(jobWorkMovement).where(eq(jobWorkMovement.job_work_id, id));
    const t = totalsOf(moves);
    const rec = jobWorkReconciliation({
      sent: t.sent, processedReturned: new Dec(t.processedReturned).plus(input.processedQty).toString(), yieldPct: jw.yield_pct,
      unprocessedReturned: new Dec(t.unprocessedReturned).plus(input.unprocessedQty).toString(), wastage: new Dec(t.wastage).plus(input.wastageQty).toString(),
      allowedWastagePct: jw.allowed_wastage_pct,
    });
    if (rec.overReturned) throw badRequest(`That accounts for more material than was sent (${t.sent}) at ${trim(jw.yield_pct)}% yield`, { processedQty: 'More than sent' });
    const c = ctx();
    const batch = input.batch || null;
    const rows = ([['processed', input.processedQty], ['unprocessed', input.unprocessedQty], ['wastage', input.wastageQty]] as const).filter(([, q]) => /[1-9]/.test(q));
    await db().insert(jobWorkMovement).values(rows.map(([kind, quantity]) => ({
      id: uuidv7(), tenant_id: c.tenantId!, job_work_id: id, kind, quantity, batch: kind === 'wastage' ? null : batch, challan: input.partyChallan || null,
      moved_on: input.receivedOn, created_by: c.userId, updated_by: c.userId,
    })));
    const stock = rows.filter(([kind]) => kind !== 'wastage').map(([kind, quantity]) => ({
      id: uuidv7(), tenant_id: c.tenantId!, product_id: kind === 'processed' ? jw.output_product_id : jw.input_product_id, location_id: jw.location_id,
      batch, quantity, kind: 'job_work' as const, ref_type: 'mfg.job_work', ref_id: id,
      note: `${kind === 'processed' ? 'Processed' : 'Unprocessed'} return on ${jw.number}${input.partyChallan ? ` · party challan ${input.partyChallan}` : ''}`, created_by: c.userId,
    }));
    if (stock.length) await db().insert(stockEntry).values(stock);
    await this.bump(id, input.version);
    await emit({ type: 'mfg.job_work.received', aggregateType: 'mfg.job_work', aggregateId: id });
    return { version: input.version + 1, reconciliation: rec };
  }

  /** Closes the order once nothing remains with the job worker. */
  @Post(':id/close') @Can('production.read', 'production.write')
  async close(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { version } = z.object({ version: z.number().int().positive() }).parse(body);
    await this.lock(id, version);
    const view = await this.load(id);
    if (new Dec(view.reconciliation.withJobWorker).gt(0)) throw conflict(`${view.reconciliation.withJobWorker} ${view.unit} is still with the job worker. Record the return or wastage first.`);
    await db().update(jobWork).set({ status: 'closed', version: version + 1, updated_by: ctx().userId, updated_at: new Date() }).where(eq(jobWork.id, id));
    await emit({ type: 'mfg.job_work.closed', aggregateType: 'mfg.job_work', aggregateId: id });
    return { status: 'closed', version: version + 1 };
  }

  private async lock(id: string, version: number) {
    const [jw] = await db().select().from(jobWork).where(eq(jobWork.id, id)).for('update');
    if (!jw) throw notFound('Job-work order');
    if (jw.version !== version) throw conflict('This job-work order changed. Reload it before saving.');
    if (jw.status !== 'open') throw conflict('This job-work order is closed');
    return jw;
  }

  private async bump(id: string, version: number) {
    await db().update(jobWork).set({ version: version + 1, updated_by: ctx().userId, updated_at: new Date() }).where(eq(jobWork.id, id));
  }

  private async load(id: string): Promise<JobWorkView> {
    const out = aliasedTable(product, 'output');
    const [h] = await db().select({
      jw: jobWork, partyName: sql<string>`${party.legal_name}`, inputSku: sql<string>`${product.sku}`, inputName: sql<string>`${product.name}`,
      outputSku: sql<string>`${out.sku}`, outputName: sql<string>`${out.name}`, unit: sql<string>`${uom.code}`, locationName: sql<string>`${location.name}`,
    }).from(jobWork).innerJoin(party, eq(party.id, jobWork.party_id)).innerJoin(product, eq(product.id, jobWork.input_product_id))
      .innerJoin(out, eq(out.id, jobWork.output_product_id)).innerJoin(uom, eq(uom.id, sql`${product.base_uom_id}`))
      .innerJoin(location, eq(location.id, jobWork.location_id)).where(eq(jobWork.id, id));
    if (!h) throw notFound('Job-work order');
    const jw = h.jw;
    const today = indiaDate();
    const raw = await db().select().from(jobWorkMovement).where(eq(jobWorkMovement.job_work_id, id)).orderBy(asc(jobWorkMovement.moved_on), asc(jobWorkMovement.created_at));
    const t = totalsOf(raw);
    const reconciliation = jobWorkReconciliation({ ...t, yieldPct: jw.yield_pct, allowedWastagePct: jw.allowed_wastage_pct });
    const open = jw.status === 'open' && new Dec(reconciliation.withJobWorker).gt(0);
    // ponytail: the clock runs on every challan while anything is still out; FIFO matching of returns to challans when the ITC-04 filing needs it.
    const movements: JobWorkMovement[] = raw.map((m) => ({
      id: m.id, kind: m.kind, quantity: trim(m.quantity), batch: m.batch, challan: m.challan, on: m.moved_on, dueOn: m.due_on,
      daysLeft: m.due_on && open ? days(today, m.due_on) : null,
    }));
    return {
      id, version: jw.version, number: jw.number, status: jw.status, partyId: jw.party_id, partyName: h.partyName, process: jw.process,
      inputProductId: jw.input_product_id, inputSku: h.inputSku, inputName: h.inputName, outputProductId: jw.output_product_id, outputSku: h.outputSku, outputName: h.outputName,
      unit: h.unit, locationId: jw.location_id, locationName: h.locationName, goodsKind: jw.goods_kind, yieldPct: trim(jw.yield_pct),
      allowedWastagePct: trim(jw.allowed_wastage_pct), ratePerUnit: trim(jw.rate_per_unit), note: jw.note, movements, totals: t, reconciliation,
      amountPayable: new Dec(t.processedReturned).times(jw.rate_per_unit).toFixed(2), overdue: movements.some((m) => m.daysLeft !== null && m.daysLeft < 0),
      createdAt: jw.created_at.toISOString(),
    };
  }
}
