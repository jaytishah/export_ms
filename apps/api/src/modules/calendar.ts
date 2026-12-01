import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { and, asc, eq, gte, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AppointmentSchema, Dec, TargetSchema, type AppointmentView, type TargetProgress } from '@jahaaz/shared';
import { ctx, db } from '../core/context';
import { badRequest, notFound } from '../core/errors';
import { Can } from '../core/http';
import { emit, notify } from '../core/platform';
import { uuidv7 } from '../core/util';
import { appointment, salesTarget } from '../db/schema';

const ownerName = sql<string | null>`(select u.name from core."user" u where u.id = ${appointment.owner_id})`;

/** Buyer and lead meetings, shown in the salesperson's and the buyer's time zones (1.2.6). */
@Controller('v1/appointments') @Can('leads.read')
export class AppointmentsController {
  @Get()
  async list(@Query() query: unknown): Promise<AppointmentView[]> {
    const { from, days } = z.object({ from: z.iso.date().optional(), days: z.coerce.number().int().min(1).max(92).default(30) }).parse(query);
    const start = new Date(`${from ?? new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`);
    const end = new Date(start.getTime() + days * 86_400_000);
    const rows = await db().select({ a: appointment, owner: ownerName }).from(appointment)
      .where(and(gte(appointment.starts_at, start), lt(appointment.starts_at, end))).orderBy(asc(appointment.starts_at));
    return rows.map(({ a, owner }) => ({
      id: a.id, title: a.title, startsAt: a.starts_at.toISOString(), minutes: a.minutes, timeZone: a.time_zone, kind: a.kind, meetingLink: a.meeting_link,
      leadId: a.lead_id, buyerId: a.buyer_id, withName: a.with_name, notes: a.notes, ownerName: owner, status: a.status, outcome: a.outcome,
    }));
  }

  @Post() @Can('leads.read', 'leads.write')
  async create(@Body() body: unknown) {
    const a = AppointmentSchema.parse(body);
    try { new Intl.DateTimeFormat('en', { timeZone: a.timeZone }); } catch { throw badRequest('Choose a valid time zone', { timeZone: 'Unknown time zone' }); }
    const c = ctx();
    const id = uuidv7();
    await db().insert(appointment).values({
      id, tenant_id: c.tenantId!, title: a.title, starts_at: new Date(a.startsAt), minutes: a.minutes, time_zone: a.timeZone, kind: a.kind,
      meeting_link: a.meetingLink ?? null, lead_id: a.leadId ?? null, buyer_id: a.buyerId ?? null, with_name: a.withName, notes: a.notes ?? null,
      owner_id: c.userId, created_by: c.userId, updated_by: c.userId,
    });
    if (c.userId) await notify({ userId: c.userId, kind: 'appointment.booked', title: `Booked: ${a.title}`, body: `With ${a.withName}`, link: '/calendar' });
    await emit({ type: 'sales.appointment.booked', aggregateType: 'sales.appointment', aggregateId: id });
    return { id };
  }

  /** Mark done (with what was agreed) or cancelled. */
  @Patch(':id') @Can('leads.read', 'leads.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const u = z.object({ status: z.enum(['scheduled', 'done', 'cancelled']), outcome: z.string().trim().max(1000).optional() }).parse(body);
    const [row] = await db().update(appointment).set({ status: u.status, outcome: u.outcome ?? null, updated_at: new Date(), updated_by: ctx().userId, version: sql`${appointment.version} + 1` })
      .where(eq(appointment.id, id)).returning({ id: appointment.id });
    if (!row) throw notFound('Appointment');
    return row;
  }
}

/** Monthly targets and progress per salesperson (1.2.6). */
@Controller('v1/targets') @Can('leads.read')
export class TargetsController {
  /**
   * Progress for a month: won value is the accepted quotation totals (in the target's currency) on deals owned by
   * that person, counted in the month the quote was accepted; qualified leads are leads they own that reached
   * Qualified or Converted that month.
   */
  @Get()
  async list(@Query() query: unknown): Promise<TargetProgress[]> {
    const { month } = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).default(new Date().toISOString().slice(0, 7)) }).parse(query);
    const rows = await db().execute<{
      id: string; user_id: string; name: string; month: string; currency: string; order_value: string; qualified_leads: number; won: string; qualified_done: number;
    }>(sql`
      select t.id, t.user_id, u.name, t.month, t.currency, t.order_value::text, t.qualified_leads,
             coalesce((select sum((r.snapshot->>'total')::numeric) from sales.quotation q
                       join sales.quotation_revision r on r.quotation_id = q.id and r.revision = q.revision
                       join sales.opportunity o on o.id = q.opportunity_id
                       where q.status = 'accepted' and o.owner_id = t.user_id and r.snapshot->'currency'->>'code' = t.currency
                         and to_char(q.updated_at at time zone 'Asia/Kolkata', 'YYYY-MM') = t.month), 0)::text as won,
             (select count(*)::int from sales.lead l where l.owner_id = t.user_id and l.status in ('qualified', 'converted')
                and to_char(l.updated_at at time zone 'Asia/Kolkata', 'YYYY-MM') = t.month) as qualified_done
      from sales.target t join core."user" u on u.id = t.user_id
      where t.month = ${month} order by u.name`);
    return rows.rows.map((r) => {
      const goal = new Dec(r.order_value);
      return {
        id: r.id, userId: r.user_id, name: r.name, month: r.month, currency: r.currency, orderValue: goal.toFixed(2), wonValue: new Dec(r.won).toFixed(2),
        qualifiedLeads: r.qualified_leads, qualifiedDone: r.qualified_done,
        pct: goal.gt(0) ? Math.round(new Dec(r.won).div(goal).times(100).toNumber()) : 0,
      };
    });
  }

  /** Set or change a person's target for a month. */
  @Post() @Can('leads.read', 'sales.approve')
  async set(@Body() body: unknown) {
    const t = TargetSchema.parse(body);
    const c = ctx();
    const [m] = (await db().execute<{ ok: number }>(sql`select 1 as ok from core.membership where user_id = ${t.userId} and status = 'active'`)).rows;
    if (!m) throw badRequest('Choose a member of this workspace', { userId: 'Not a member' });
    await db().insert(salesTarget).values({
      id: uuidv7(), tenant_id: c.tenantId!, user_id: t.userId, month: t.month, currency: t.currency, order_value: t.orderValue, qualified_leads: t.qualifiedLeads,
      created_by: c.userId, updated_by: c.userId,
    }).onConflictDoUpdate({
      target: [salesTarget.tenant_id, salesTarget.user_id, salesTarget.month],
      set: { currency: t.currency, order_value: t.orderValue, qualified_leads: t.qualifiedLeads, updated_at: new Date(), updated_by: c.userId, version: sql`${salesTarget.version} + 1` },
    });
    return { ok: true };
  }
}
