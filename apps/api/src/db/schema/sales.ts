import { sql } from 'drizzle-orm';
import { boolean, check, date, index, integer, jsonb, numeric, pgSchema, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import type { CommercialSnapshot, LeadNote, LeadRuleConfig, LeadSource, LeadStatus, QuoteDraft, QuoteStatus, SampleStatus } from '@jahaaz/shared';
import { auditCols } from './core';
import { buyer, currency, legal_entity, pipeline_stage, product, uom } from './masters';

export const sales = pgSchema('sales');

export const opportunity = sales.table('opportunity', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  buyer_id: uuid('buyer_id').notNull().references(() => buyer.id),
  owner_id: uuid('owner_id').notNull(),
  title: text('title').notNull(),
  notes: text('notes'),
  /** Null until first moved: the board shows it in the first open stage. */
  stage_id: uuid('stage_id').references(() => pipeline_stage.id),
  estimate_value: numeric('estimate_value', { precision: 18, scale: 4 }),
  estimate_currency_id: uuid('estimate_currency_id').references(() => currency.id),
  expected_close: date('expected_close', { mode: 'string' }),
  next_step: text('next_step'),
  next_step_due: date('next_step_due', { mode: 'string' }),
  competitors: text('competitors'),
  outcome_reason: text('outcome_reason'),
  ...auditCols(),
}, (t) => [
  index('opportunity_tenant_created_idx').on(t.tenant_id, t.created_at),
  check('opportunity_estimate_value_positive', sql`${t.estimate_value} is null or ${t.estimate_value} > 0`),
]);

export const opportunityLine = sales.table('opportunity_line', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  opportunity_id: uuid('opportunity_id').notNull().references(() => opportunity.id),
  line_no: integer('line_no').notNull(),
  product_id: uuid('product_id').notNull().references(() => product.id),
  uom_id: uuid('uom_id').notNull().references(() => uom.id),
  quantity: numeric('quantity', { precision: 18, scale: 6 }).notNull(),
  ...auditCols(),
}, (t) => [
  unique('opportunity_line_number_uq').on(t.opportunity_id, t.line_no),
  check('opportunity_line_quantity_positive', sql`${t.quantity} > 0`),
]);

export const quotation = sales.table('quotation', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  opportunity_id: uuid('opportunity_id').notNull().unique().references(() => opportunity.id),
  entity_id: uuid('entity_id').notNull().references(() => legal_entity.id),
  fy: text('fy').notNull(),
  number: text('number').notNull(),
  status: text('status').$type<QuoteStatus>().notNull(),
  revision: integer('revision').notNull(),
  acceptance_reference: text('acceptance_reference'),
  ...auditCols(),
}, (t) => [unique('quotation_number_uq').on(t.tenant_id, t.entity_id, t.fy, t.number)]);

export const quoteRevision = sales.table('quotation_revision', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  quotation_id: uuid('quotation_id').notNull().references(() => quotation.id),
  revision: integer('revision').notNull(),
  pricing: jsonb('pricing').$type<QuoteDraft>().notNull(),
  snapshot: jsonb('snapshot').$type<CommercialSnapshot>().notNull(),
  ...auditCols(),
}, (t) => [unique('quotation_revision_uq').on(t.quotation_id, t.revision)]);

/** Product samples sent against an enquiry (1.3.6). */
export const sample = sales.table('sample', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  opportunity_id: uuid('opportunity_id').notNull().references(() => opportunity.id),
  product_id: uuid('product_id').notNull().references(() => product.id),
  uom_id: uuid('uom_id').notNull().references(() => uom.id),
  quantity: numeric('quantity', { precision: 12, scale: 3 }).notNull(),
  purpose: text('purpose').notNull(),
  cost_inr: numeric('cost_inr', { precision: 14, scale: 2 }),
  status: text('status').$type<SampleStatus>().notNull(),
  courier: text('courier'),
  awb: text('awb'),
  dispatched_on: date('dispatched_on', { mode: 'string' }),
  delivered_on: date('delivered_on', { mode: 'string' }),
  feedback: text('feedback'),
  approved: boolean('approved'),
  ...auditCols(),
}, (t) => [
  index('sample_opportunity_idx').on(t.opportunity_id),
  check('sample_quantity_positive', sql`${t.quantity} > 0`),
]);

/** A person or company that reached out but is not yet a buyer (D-14), from any channel, in one inbox. */
export const lead = sales.table('lead', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  source: text('source').$type<LeadSource>().notNull(),
  status: text('status').$type<LeadStatus>().notNull().default('new'),
  name: text('name').notNull(),
  company: text('company'),
  email: text('email'),
  phone: text('phone'),
  country: text('country'),
  product_interest: text('product_interest'),
  message: text('message'),
  campaign: text('campaign'),
  tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
  fit: integer('fit').notNull().default(0),
  intent: integer('intent').notNull().default(0),
  grade: text('grade').$type<'A' | 'B' | 'C' | 'D'>().notNull().default('D'),
  owner_id: uuid('owner_id'),
  notes: jsonb('notes').$type<LeadNote[]>().notNull().default(sql`'[]'::jsonb`),
  lost_reason: text('lost_reason'),
  buyer_id: uuid('buyer_id').references(() => buyer.id),
  opportunity_id: uuid('opportunity_id').references(() => opportunity.id),
  ...auditCols(),
}, (t) => [
  index('lead_inbox_idx').on(t.tenant_id, t.status, t.created_at),
  index('lead_email_idx').on(t.tenant_id, t.email),
]);

/** A public capture point (website form, portal webhook). Its id is the public form key, not a secret. */
export const leadForm = sales.table('lead_form', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  name: text('name').notNull(),
  source: text('source').$type<LeadSource>().notNull().default('website'),
  active: boolean('active').notNull().default(true),
  ...auditCols(),
});

/** Lead automation rule (8.3.1): conditions and actions, run in sort order on every new lead. */
export const leadRule = sales.table('lead_rule', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  name: text('name').notNull(),
  active: boolean('active').notNull().default(true),
  sort_order: integer('sort_order').notNull().default(0),
  conditions: jsonb('conditions').$type<LeadRuleConfig['conditions']>().notNull(),
  actions: jsonb('actions').$type<LeadRuleConfig['actions']>().notNull(),
  runs: integer('runs').notNull().default(0),
  last_run_at: timestamp('last_run_at', { withTimezone: true }),
  ...auditCols(),
});

/** Buyer and lead meetings (1.2.6). */
export const appointment = sales.table('appointment', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  title: text('title').notNull(),
  starts_at: timestamp('starts_at', { withTimezone: true }).notNull(),
  minutes: integer('minutes').notNull().default(30),
  time_zone: text('time_zone').notNull(),
  kind: text('kind').$type<'call' | 'video' | 'visit' | 'trade_fair'>().notNull(),
  meeting_link: text('meeting_link'),
  lead_id: uuid('lead_id').references(() => lead.id),
  buyer_id: uuid('buyer_id').references(() => buyer.id),
  with_name: text('with_name').notNull(),
  notes: text('notes'),
  owner_id: uuid('owner_id'),
  status: text('status').$type<'scheduled' | 'done' | 'cancelled'>().notNull().default('scheduled'),
  outcome: text('outcome'),
  ...auditCols(),
}, (t) => [index('appointment_when_idx').on(t.tenant_id, t.starts_at)]);

/** Monthly target per salesperson (1.2.6). */
export const salesTarget = sales.table('target', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  user_id: uuid('user_id').notNull(),
  month: text('month').notNull(),
  currency: text('currency').notNull(),
  order_value: numeric('order_value', { precision: 18, scale: 2 }).notNull(),
  qualified_leads: integer('qualified_leads').notNull().default(0),
  ...auditCols(),
}, (t) => [unique('target_user_month_uq').on(t.tenant_id, t.user_id, t.month)]);
