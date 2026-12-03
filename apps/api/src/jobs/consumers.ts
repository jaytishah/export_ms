import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import { MASTERS, iecUpdateDue, type MasterSpec } from '@jahaaz/shared';
import { sysDb } from '../db/client';
import { clock, outboxEvent, processedEvent } from '../db/schema';
import { db, runInTenant, systemCtx } from '../core/context';
import { evaluateClock, transition, upsertExpiryClock } from '../core/clocks';
import { tableOf } from '../modules/masters';
import { enqueue, type BackgroundJob } from './queues';

export interface EventJob {
  id: string;
  tenantId: string;
  type: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}

type Handler = (e: EventJob) => Promise<void>;

/** Subscribers per event-type prefix. Each runs in its own tenant transaction, at most once per event. */
export const CONSUMERS: Record<string, { match: (type: string) => boolean; handle: Handler }> = {
  'expiry-clocks': {
    match: (t) => /^mdm\.(exporter_licence|lut)\.(created|updated|archived|restored)$/.test(t),
    async handle(e) {
      const kind = e.payload.kind as keyof typeof MASTERS;
      const spec = MASTERS[kind] as MasterSpec;
      const t = tableOf(kind);
      const [r] = await db().select().from(t).where(eq(t.id, e.aggregateId));
      if (!r) return;
      await upsertExpiryClock({
        subjectType: `${spec.schema}.${spec.table}`, subjectId: e.aggregateId,
        title: `${spec.label} ${String(r[spec.title])}${spec.subtitle ? ` (${String(r[spec.subtitle])})` : ''}`,
        dueDate: r.archived_at ? null : ((r[spec.expiry!] as string | null) ?? null),
        ownerId: (r.created_by as string | null) ?? null,
      });
      // IEC has no expiry but must be updated on the DGFT portal every year between 1 April and 30 June.
      if (kind === 'exporter_licence' && r.kind === 'IEC') {
        const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
        await upsertExpiryClock({
          subjectType: 'mdm.exporter_licence.iec_update', subjectId: e.aggregateId, title: `IEC ${String(r.number)}: annual update on DGFT`,
          dueDate: r.archived_at ? null : iecUpdateDue((r.annual_update_on as string | null) ?? null, today),
          ownerId: (r.created_by as string | null) ?? null, nextAction: 'Update the IEC on the DGFT portal (1 April to 30 June)',
        });
      }
    },
  },
};

/** Run one consumer for one event, idempotently (BR-28). */
export async function runConsumer(name: string, e: EventJob) {
  const c = CONSUMERS[name];
  if (!c) throw new Error(`Unknown consumer ${name}`);
  await runInTenant(systemCtx(e.tenantId, `event:${e.id}`), async () => {
    const claimed = await db().insert(processedEvent).values({ consumer: name, event_id: e.id, tenant_id: e.tenantId })
      .onConflictDoNothing().returning();
    if (!claimed.length) return;
    await c.handle(e);
  });
}

export function runQueuedEvent(job: BackgroundJob) {
  return runConsumer(job.job_name, { ...(job.payload as unknown as EventJob), tenantId: job.tenant_id });
}

/** Claim undispatched outbox events across tenants (owner role) and fan out to consumer jobs. */
export async function relayOutbox(batch = 100): Promise<number> {
  return sysDb().transaction(async (tx) => {
    const rows = await tx.execute<{ id: string }>(sql`
      select id from core.outbox_event where dispatched_at is null
      order by occurred_at limit ${batch} for update skip locked`);
    const ids = rows.rows.map((r) => r.id);
    if (!ids.length) return 0;
    const events = await tx.select().from(outboxEvent).where(inArray(outboxEvent.id, ids));
    for (const ev of events) {
      for (const [name, c] of Object.entries(CONSUMERS)) {
        if (!c.match(ev.type)) continue;
        const job: EventJob = {
          id: ev.id, tenantId: ev.tenant_id, type: ev.type, aggregateType: ev.aggregate_type,
          aggregateId: ev.aggregate_id, payload: ev.payload as Record<string, unknown>,
        };
        await enqueue(tx, 'events', name, { ...job }, `${name}:${ev.id}`);
      }
    }
    await tx.update(outboxEvent).set({ dispatched_at: new Date() }).where(inArray(outboxEvent.id, ids));
    return ids.length;
  });
}

/** Move clocks whose next threshold has passed. Claims across tenants, transitions inside each tenant. */
export async function sweepClocks(now = new Date()): Promise<number> {
  const due = await sysDb().select({ id: clock.id, tenant_id: clock.tenant_id }).from(clock)
    .where(and(lte(clock.next_check_at, now), inArray(clock.status, ['running', 'warning', 'critical']))).limit(500);
  for (const d of due) {
    await runInTenant(systemCtx(d.tenant_id, 'clock-sweeper'), async () => {
      const [c] = await db().select().from(clock).where(eq(clock.id, d.id)).for('update');
      if (!c) return;
      const ev = evaluateClock(c.due_at, c.warn_days, now);
      await db().update(clock).set({ next_check_at: ev.nextCheckAt }).where(eq(clock.id, c.id));
      if (ev.status !== c.status) await transition(c, ev.status);
    });
  }
  return due.length;
}
