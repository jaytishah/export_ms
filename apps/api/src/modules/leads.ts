import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  LEAD_SOURCES, LEAD_STATUSES, LeadInputSchema, LeadRuleSchema, LeadUpdateSchema, PublicLeadSchema, nextAssignee, ruleMatches, scoreIncoming,
  type LeadList, type LeadRow, type LeadRuleView, type LeadSource,
} from '@jahaaz/shared';
import { ctx, db, runInTenant, systemCtx } from '../core/context';
import { AppError, badRequest, conflict, notFound } from '../core/errors';
import { Can, Public } from '../core/http';
import { emit } from '../core/platform';
import { uuidv7 } from '../core/util';
import { sysDb } from '../db/client';
import { lead, leadForm, leadRule, task } from '../db/schema';
import { MastersService } from './masters';

const masters = new MastersService();

type Raw = typeof lead.$inferSelect & { owner_name: string | null };
const toRow = (r: Raw): LeadRow => ({
  id: r.id, version: r.version, source: r.source, status: r.status, name: r.name, company: r.company, email: r.email, phone: r.phone,
  country: r.country, productInterest: r.product_interest, message: r.message, campaign: r.campaign, tags: r.tags, fit: r.fit, intent: r.intent,
  grade: r.grade, ownerName: r.owner_name, notes: r.notes, lostReason: r.lost_reason, buyerId: r.buyer_id, enquiryId: r.opportunity_id,
  createdAt: r.created_at.toISOString(),
});
const ownerName = sql<string | null>`(select u.name from core."user" u where u.id = ${lead.owner_id})`;

/**
 * Stores a lead from any channel. A lead whose email matches an open lead is not duplicated (1.1.6): the
 * existing one gets a note that they came back, and through which channel.
 */
export async function captureLead(input: z.output<typeof LeadInputSchema>, by: string | null) {
  const c = ctx();
  const email = input.email?.toLowerCase();
  if (email) {
    const [dup] = await db().select().from(lead).where(and(eq(lead.email, email), sql`${lead.status} not in ('converted', 'lost')`)).limit(1);
    if (dup) {
      await db().update(lead).set({
        notes: [...dup.notes, { at: new Date().toISOString(), by, text: `Got in touch again via ${input.source}${input.message ? `: ${input.message.slice(0, 500)}` : ''}` }],
        version: dup.version + 1, updated_at: new Date(), updated_by: c.userId,
      }).where(eq(lead.id, dup.id));
      return { id: dup.id, duplicate: true };
    }
  }
  const score = scoreIncoming({ ...input, source: input.source });
  const id = uuidv7();
  await db().insert(lead).values({
    id, tenant_id: c.tenantId!, source: input.source, name: input.name, company: input.company ?? null, email: email ?? null, phone: input.phone ?? null,
    country: input.country ?? null, product_interest: input.productInterest ?? null, message: input.message ?? null, campaign: input.campaign ?? null,
    tags: input.tags, fit: score.fit, intent: score.intent, grade: score.grade, created_by: c.userId, updated_by: c.userId,
  });
  await emit({ type: 'sales.lead.captured', aggregateType: 'sales.lead', aggregateId: id, payload: { source: input.source, grade: score.grade } });
  const applied = await runRules(id);
  return { id, duplicate: false, rules: applied };
}

const istDate = (days: number) => new Date(Date.now() + 5.5 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Runs every active rule, in order, against a new lead (8.3.1). Matching rules assign an owner (in turn when
 * several people are listed; the first rule to assign wins), add tags, move the stage and create a follow-up
 * task. Each action is written to the lead's activity so people can see why something happened.
 */
async function runRules(id: string) {
  const rules = await db().select().from(leadRule).where(eq(leadRule.active, true)).orderBy(asc(leadRule.sort_order), asc(leadRule.created_at));
  if (!rules.length) return [];
  const [l] = await db().select().from(lead).where(eq(lead.id, id));
  if (!l) return [];
  const c = ctx();
  let owner = l.owner_id, status = l.status;
  const tags = new Set(l.tags);
  const notes = [...l.notes];
  const applied: string[] = [];
  for (const r of rules) {
    if (!ruleMatches(r.conditions, { source: l.source, grade: l.grade, country: l.country, message: l.message, productInterest: l.product_interest, company: l.company })) continue;
    const did: string[] = [];
    const who = !owner ? nextAssignee(r.actions.assignTo, r.runs) : null;
    if (who) {
      const [m] = (await db().execute<{ name: string }>(sql`select u.name from core.membership m join core."user" u on u.id = m.user_id where m.user_id = ${who} and m.status = 'active'`)).rows;
      if (m) { owner = who; did.push(`assigned to ${m.name}`); }
    }
    const newTags = r.actions.addTags.filter((t) => !tags.has(t));
    newTags.forEach((t) => tags.add(t));
    if (newTags.length) did.push(`tagged ${newTags.join(', ')}`);
    if (r.actions.setStatus && status === 'new') { status = r.actions.setStatus; did.push(`moved to ${status}`); }
    if (r.actions.taskTitle) {
      await db().insert(task).values({
        id: uuidv7(), tenant_id: c.tenantId!, subject_type: 'sales.lead', subject_id: id, title: `${r.actions.taskTitle}: ${l.name}`,
        assignee_id: owner ?? c.userId ?? null, due_date: istDate(r.actions.taskDueDays), created_by: c.userId, updated_by: c.userId,
      });
      did.push(`task "${r.actions.taskTitle}" due in ${r.actions.taskDueDays} ${r.actions.taskDueDays === 1 ? 'day' : 'days'}`);
    }
    await db().update(leadRule).set({ runs: r.runs + 1, last_run_at: new Date() }).where(eq(leadRule.id, r.id));
    notes.push({ at: new Date().toISOString(), by: `Automation: ${r.name}`, text: did.length ? `Rule applied: ${did.join('; ')}.` : 'Rule matched; nothing to change.' });
    applied.push(r.name);
  }
  if (applied.length) {
    await db().update(lead).set({ owner_id: owner, status, tags: [...tags], notes, version: l.version + 1, updated_at: new Date() }).where(eq(lead.id, id));
  }
  return applied;
}

@Controller('v1/leads') @Can('leads.read')
export class LeadsController {
  /** The inbox: newest first, filterable, with counts per source and status for the side lists. */
  @Get()
  async list(@Query() query: unknown): Promise<LeadList> {
    const f = z.object({
      q: z.string().trim().max(160).optional(), source: z.enum(LEAD_SOURCES).optional(), status: z.enum(LEAD_STATUSES).optional(),
      grade: z.enum(['A', 'B', 'C', 'D']).optional(),
    }).parse(query);
    const pattern = f.q ? `%${f.q.replace(/[\\%_]/g, '\\$&')}%` : null;
    const rows = await db().select({ l: lead, owner_name: ownerName }).from(lead).where(and(
      f.source ? eq(lead.source, f.source) : undefined, f.status ? eq(lead.status, f.status) : undefined, f.grade ? eq(lead.grade, f.grade) : undefined,
      pattern ? sql`(${lead.name} ilike ${pattern} or ${lead.company} ilike ${pattern} or ${lead.email} ilike ${pattern} or ${lead.phone} ilike ${pattern} or ${lead.product_interest} ilike ${pattern})` : undefined,
    )).orderBy(desc(lead.created_at)).limit(300);
    const counts = await db().execute<{ source: string; status: string; n: number }>(sql`select source, status, count(*)::int as n from sales.lead group by source, status`);
    const bySource: Record<string, number> = {}, byStatus: Record<string, number> = {};
    let total = 0;
    for (const r of counts.rows) { bySource[r.source] = (bySource[r.source] ?? 0) + r.n; byStatus[r.status] = (byStatus[r.status] ?? 0) + r.n; total += r.n; }
    return { rows: rows.map((r) => toRow({ ...r.l, owner_name: r.owner_name })), bySource, byStatus, total };
  }

  @Post() @Can('leads.read', 'leads.write')
  create(@Body() body: unknown) {
    return captureLead(LeadInputSchema.parse(body), ctx().userId ?? null);
  }

  /** Bulk add (CSV paste or portal export), one result per row so the user sees what was skipped. */
  @Post('bulk') @Can('leads.read', 'leads.write')
  async bulk(@Body() body: unknown) {
    const { rows } = z.object({ rows: z.array(z.unknown()).min(1).max(500) }).parse(body);
    const out: { row: number; id?: string; duplicate?: boolean; error?: string }[] = [];
    for (const [i, raw] of rows.entries()) {
      const p = LeadInputSchema.safeParse(raw);
      if (!p.success) { out.push({ row: i + 1, error: p.error.issues[0]?.message ?? 'Invalid row' }); continue; }
      out.push({ row: i + 1, ...(await captureLead(p.data, ctx().userId ?? null)) });
    }
    return { results: out, added: out.filter((r) => r.id && !r.duplicate).length };
  }

  @Patch(':id') @Can('leads.read', 'leads.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const u = LeadUpdateSchema.parse(body);
    const [cur] = await db().select().from(lead).where(eq(lead.id, id));
    if (!cur) throw notFound('Lead');
    if (cur.version !== u.version) throw conflict('This lead changed. Reload it before saving.');
    if (u.status === 'lost' && !u.lostReason && !cur.lost_reason) throw badRequest('Say why the lead was lost', { lostReason: 'Required' });
    if (u.status === 'converted' && !cur.buyer_id) throw badRequest('Use Convert to buyer to convert a lead');
    const c = ctx();
    const who = (await db().execute<{ name: string }>(sql`select name from core."user" where id = ${c.userId}`)).rows[0]?.name ?? null;
    await db().update(lead).set({
      status: u.status ?? cur.status, owner_id: u.ownerId === '' ? null : (u.ownerId ?? cur.owner_id), tags: u.tags ?? cur.tags,
      lost_reason: u.lostReason ?? cur.lost_reason,
      notes: u.note ? [...cur.notes, { at: new Date().toISOString(), by: who, text: u.note }] : cur.notes,
      version: cur.version + 1, updated_at: new Date(), updated_by: c.userId,
    }).where(eq(lead.id, id));
    return { version: cur.version + 1 };
  }

  /** Turns a qualified lead into a buyer with a contact (D-14); the enquiry is then raised for that buyer. */
  @Post(':id/convert') @Can('leads.read', 'leads.write', 'buyers.write')
  async convert(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { countryId } = z.object({ countryId: z.uuid() }).parse(body);
    const [cur] = await db().select().from(lead).where(eq(lead.id, id));
    if (!cur) throw notFound('Lead');
    if (cur.buyer_id) throw conflict('This lead is already a buyer');
    const buyer = await masters.create('buyer', {
      legal_name: cur.company || cur.name, country_id: countryId, payment_terms: '', tags: [...cur.tags, `lead:${cur.source}`],
    });
    await masters.create('contact', { buyer_id: buyer.id, name: cur.name, email: cur.email ?? '', phone: cur.phone ?? '', whatsapp_opt_in: cur.source === 'whatsapp' });
    const c = ctx();
    await db().update(lead).set({ status: 'converted', buyer_id: buyer.id, version: cur.version + 1, updated_at: new Date(), updated_by: c.userId }).where(eq(lead.id, id));
    await emit({ type: 'sales.lead.converted', aggregateType: 'sales.lead', aggregateId: id, payload: { buyerId: buyer.id } });
    return { buyerId: buyer.id };
  }

  /** Capture points for websites and portals; one is created on first visit so there is always a form to embed. */
  @Get('forms')
  async forms() {
    let rows = await db().select().from(leadForm).orderBy(leadForm.created_at);
    if (!rows.length) {
      const c = ctx();
      await db().insert(leadForm).values({ id: uuidv7(), tenant_id: c.tenantId!, name: 'Website enquiry form', source: 'website', created_by: c.userId, updated_by: c.userId });
      rows = await db().select().from(leadForm).orderBy(leadForm.created_at);
    }
    return rows.map((r) => ({ id: r.id, name: r.name, source: r.source, active: r.active }));
  }

  @Post('forms') @Can('leads.read', 'leads.write')
  async addForm(@Body() body: unknown) {
    const { name, source } = z.object({ name: z.string().trim().min(2).max(80), source: z.enum(LEAD_SOURCES) }).parse(body);
    const c = ctx();
    const id = uuidv7();
    await db().insert(leadForm).values({ id, tenant_id: c.tenantId!, name, source, created_by: c.userId, updated_by: c.userId });
    return { id };
  }
}

/** Automation rules for the leads inbox. */
@Controller('v1/leads/rules') @Can('leads.read')
export class LeadRulesController {
  @Get()
  async list(): Promise<LeadRuleView[]> {
    const rows = await db().select().from(leadRule).orderBy(asc(leadRule.sort_order), asc(leadRule.created_at));
    return rows.map((r) => ({ id: r.id, version: r.version, name: r.name, active: r.active, conditions: r.conditions, actions: r.actions, runs: r.runs, lastRunAt: r.last_run_at?.toISOString() ?? null }));
  }

  @Post() @Can('leads.read', 'leads.write')
  async create(@Body() body: unknown) {
    const r = LeadRuleSchema.parse(body);
    const c = ctx();
    const [{ n }] = (await db().execute<{ n: number }>(sql`select count(*)::int as n from sales.lead_rule`)).rows as [{ n: number }];
    const id = uuidv7();
    await db().insert(leadRule).values({ id, tenant_id: c.tenantId!, name: r.name, active: r.active, sort_order: n, conditions: r.conditions, actions: r.actions, created_by: c.userId, updated_by: c.userId });
    return { id };
  }

  @Patch(':id') @Can('leads.read', 'leads.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { version, ...rest } = z.object({ version: z.number().int().positive() }).passthrough().parse(body) as { version: number } & Record<string, unknown>;
    const [cur] = await db().select().from(leadRule).where(eq(leadRule.id, id));
    if (!cur) throw notFound('Rule');
    if (cur.version !== version) throw conflict('This rule changed. Reload it before saving.');
    const r = LeadRuleSchema.parse({ name: cur.name, active: cur.active, conditions: cur.conditions, actions: cur.actions, ...rest });
    await db().update(leadRule).set({ name: r.name, active: r.active, conditions: r.conditions, actions: r.actions, version: version + 1, updated_at: new Date(), updated_by: ctx().userId })
      .where(eq(leadRule.id, id));
    return { version: version + 1 };
  }

  @Post(':id/delete') @Can('leads.read', 'leads.write')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const [row] = await db().delete(leadRule).where(eq(leadRule.id, id)).returning({ id: leadRule.id });
    if (!row) throw notFound('Rule');
    return { id };
  }
}

const hits = new Map<string, { n: number; until: number }>();
/** At most 20 submissions per address per 10 minutes. ponytail: in-memory, per process; move to Postgres if the API scales out. */
function throttle(key: string) {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || h.until < now) { hits.set(key, { n: 1, until: now + 600_000 }); return; }
  if (++h.n > 20) throw new AppError(429, 'rate_limited', 'Too many submissions. Try again later.');
}

/** Website forms and portal webhooks post here. The form id routes the lead to its workspace. */
@Controller('v1/public/lead-forms')
export class PublicLeadFormsController {
  @Public() @Post(':id')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Req() req: { ip?: string }) {
    throttle(`${req.ip ?? 'unknown'}:${id}`);
    const input = PublicLeadSchema.parse(body);
    if (input.website) return { ok: true }; // spam trap filled: accept silently, store nothing
    const [form] = await sysDb().select().from(leadForm).where(and(eq(leadForm.id, id), eq(leadForm.active, true)));
    if (!form) throw notFound('Form');
    const parsed = LeadInputSchema.safeParse({ ...input, source: form.source as LeadSource, campaign: input.campaign ?? form.name, tags: ['inbound'] });
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Check the form');
    await runInTenant({ ...systemCtx(form.tenant_id, 'lead-form'), actorType: 'api' }, () => captureLead(parsed.data, null));
    return { ok: true };
  }
}
