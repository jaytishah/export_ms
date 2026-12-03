import { and, eq, sql } from 'drizzle-orm';
import { clock, clockEvent, rule } from '../db/schema';
import { ctx, db } from './context';
import { emit, notify } from './platform';
import { uuidv7 } from './util';

export type ClockStatus = 'running' | 'warning' | 'critical' | 'breached' | 'met' | 'paused' | 'waived';
const DAY = 86400_000;

/**
 * Pure state function for a deadline clock (brief rule 4).
 * warn_days e.g. [60, 30, 7]: within the largest → warning, within the smallest → critical, past due → breached.
 * Returns the next time the status could change, so the sweeper only rechecks when needed.
 */
export function evaluateClock(dueAt: Date, warnDays: number[], now: Date): { status: ClockStatus; nextCheckAt: Date } {
  const msLeft = dueAt.getTime() - now.getTime();
  if (msLeft <= 0) return { status: 'breached', nextCheckAt: new Date(now.getTime() + 365 * DAY) };
  const sorted = [...warnDays].sort((a, b) => b - a);
  const maxW = sorted[0] ?? 0;
  const minW = sorted[sorted.length - 1] ?? 0;
  const status: ClockStatus = msLeft <= minW * DAY ? 'critical' : msLeft <= maxW * DAY ? 'warning' : 'running';
  // Next threshold strictly ahead of now.
  const next = [...sorted.map((d) => dueAt.getTime() - d * DAY), dueAt.getTime()]
    .filter((t) => t > now.getTime())
    .sort((a, b) => a - b)[0]!;
  return { status, nextCheckAt: new Date(next) };
}

/** Active rule value for (kind, key) on a date, tenant override first (ARCHITECTURE §10). */
export async function resolveRule<T = Record<string, unknown>>(kind: string, key: string, asOf: string) {
  const [r] = await db().select().from(rule)
    .where(and(eq(rule.kind, kind), eq(rule.key, key), sql`${rule.valid_from} <= ${asOf}`,
      sql`(${rule.valid_to} is null or ${rule.valid_to} >= ${asOf})`, sql`${rule.archived_at} is null`))
    .orderBy(sql`${rule.tenant_id} is null`, sql`${rule.valid_from} desc`)
    .limit(1);
  return r ? { id: r.id as string, value: r.value as T, isSample: r.is_sample as boolean, validTo: (r.valid_to as string | null) ?? null, sourceRef: (r.source_ref as string | null) ?? null } : null;
}

/** Create or move an expiry clock for a subject. `dueDate` null closes it as met. */
export async function upsertExpiryClock(s: {
  subjectType: string; subjectId: string; title: string; dueDate: string | null; ownerId?: string | null;
  warnDays?: number[]; nextAction?: string;
}) {
  const tenantId = ctx().tenantId!;
  const [existing] = await db().select().from(clock)
    .where(and(eq(clock.subject_type, s.subjectType), eq(clock.subject_id, s.subjectId), eq(clock.kind, 'expiry')));
  if (!s.dueDate) {
    if (existing && existing.status !== 'met') await transition(existing, 'met', 'Expiry date removed');
    return;
  }
  const now = new Date();
  const r = s.warnDays ? null : await resolveRule<{ days: number[] }>('licence_expiry_warn', 'default', now.toISOString().slice(0, 10));
  const warnDays = s.warnDays ?? r?.value.days ?? [60, 30, 7];
  const dueAt = new Date(`${s.dueDate}T23:59:59+05:30`);
  const ev = evaluateClock(dueAt, warnDays, now);
  if (!existing) {
    const id = uuidv7();
    await db().insert(clock).values({
      id, tenant_id: tenantId, subject_type: s.subjectType, subject_id: s.subjectId, kind: 'expiry', title: s.title,
      owner_id: s.ownerId ?? null, starts_at: now, due_at: dueAt, warn_days: warnDays, status: ev.status,
      next_action: s.nextAction ?? 'Renew before expiry', next_check_at: ev.nextCheckAt, rule_id: r?.id ?? null,
    });
    if (ev.status !== 'running') await alert({ id, title: s.title, owner_id: s.ownerId ?? null, subject_type: s.subjectType, subject_id: s.subjectId }, ev.status);
    return;
  }
  await db().update(clock).set({
    title: s.title, due_at: dueAt, warn_days: warnDays, next_check_at: ev.nextCheckAt, met_at: null,
    updated_at: now, version: sql`${clock.version} + 1`,
  }).where(eq(clock.id, existing.id));
  if (existing.status !== ev.status) await transition({ ...existing, title: s.title }, ev.status);
}

type ClockRow = typeof clock.$inferSelect;

export async function transition(c: Pick<ClockRow, 'id' | 'status' | 'title' | 'owner_id' | 'subject_type' | 'subject_id'>, to: ClockStatus, note?: string) {
  await db().update(clock).set({
    status: to, met_at: to === 'met' ? new Date() : null, updated_at: new Date(), version: sql`${clock.version} + 1`,
  }).where(eq(clock.id, c.id));
  await db().insert(clockEvent).values({ id: uuidv7(), tenant_id: ctx().tenantId!, clock_id: c.id, from_status: c.status, to_status: to, note });
  await emit({ type: 'clock.state_changed', aggregateType: 'core.clock', aggregateId: c.id, payload: { from: c.status, to } });
  if (to === 'warning' || to === 'critical' || to === 'breached') await alert(c, to);
}

async function alert(c: Pick<ClockRow, 'id' | 'title' | 'owner_id' | 'subject_type' | 'subject_id'>, status: ClockStatus) {
  if (!c.owner_id) return;
  const kind = c.subject_type.split('.')[1];
  await notify({
    userId: c.owner_id, kind: `clock.${status}`,
    title: status === 'breached' ? `Overdue: ${c.title}` : `Due soon: ${c.title}`,
    body: `Deadline status is now ${status}.`,
    link: c.subject_type === 'sales.opportunity' ? `/sales/enquiries/${c.subject_id}`
      : c.subject_type.startsWith('lgx.shipment') ? `/shipments/${c.subject_id}`
      : c.subject_type.startsWith('ord.purchase_order') ? `/purchasing/${c.subject_id}` : `/masters/${kind}/${c.subject_id}`,
  });
}
