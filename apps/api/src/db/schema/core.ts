import { sql } from 'drizzle-orm';
import {
  bigint, boolean, customType, date, index, integer, jsonb, pgSchema, primaryKey, text, timestamp, unique, uuid,
} from 'drizzle-orm/pg-core';

export const core = pgSchema('core');
export const mdm = pgSchema('mdm');

export const ts = (n: string) => timestamp(n, { withTimezone: true, mode: 'date' });
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

/** created/updated/version columns on every mutable business table. */
export const auditCols = () => ({
  created_at: ts('created_at').notNull().defaultNow(),
  created_by: uuid('created_by'),
  updated_at: ts('updated_at').notNull().defaultNow(),
  updated_by: uuid('updated_by'),
  version: integer('version').notNull().default(1),
});

export const DEFAULT_SETTINGS = { modes: ['export'], numberStyle: 'indian', timezone: 'Asia/Kolkata' };

export const tenant = core.table('tenant', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  plan_code: text('plan_code').notNull().default('trial'),
  status: text('status').notNull().default('active'),
  settings: jsonb('settings').notNull().default(DEFAULT_SETTINGS),
  ...auditCols(),
});

export const user = core.table('user', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  password_hash: text('password_hash'),
  status: text('status').notNull().default('active'),
  invite_token_hash: text('invite_token_hash'),
  invite_expires_at: ts('invite_expires_at'),
  last_login_at: ts('last_login_at'),
  created_at: ts('created_at').notNull().defaultNow(),
});

export const role = core.table('role', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  key: text('key'),
  name: text('name').notNull(),
  permissions: text('permissions').array().notNull().default(sql`'{}'::text[]`),
  scope: text('scope').notNull().default('all'),
  mfa_required: boolean('mfa_required').notNull().default(false),
  is_system: boolean('is_system').notNull().default(false),
  ...auditCols(),
}, (t) => [unique('role_name_uq').on(t.tenant_id, t.name)]);

export const membership = core.table('membership', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  user_id: uuid('user_id').notNull(),
  role_ids: uuid('role_ids').array().notNull().default(sql`'{}'::uuid[]`),
  status: text('status').notNull().default('active'),
  ...auditCols(),
}, (t) => [unique('membership_uq').on(t.tenant_id, t.user_id), index('membership_user_idx').on(t.user_id)]);

export const session = core.table('session', {
  id: uuid('id').primaryKey(),
  token_hash: text('token_hash').notNull().unique(),
  user_id: uuid('user_id').notNull(),
  tenant_id: uuid('tenant_id'),
  mfa_state: text('mfa_state').notNull(),
  ip: text('ip'),
  user_agent: text('user_agent'),
  created_at: ts('created_at').notNull().defaultNow(),
  last_seen_at: ts('last_seen_at').notNull().defaultNow(),
  expires_at: ts('expires_at').notNull(),
  revoked_at: ts('revoked_at'),
});

export const mfaFactor = core.table('mfa_factor', {
  id: uuid('id').primaryKey(),
  user_id: uuid('user_id').notNull().unique(),
  secret_enc: text('secret_enc').notNull(),
  confirmed_at: ts('confirmed_at'),
  recovery_hashes: text('recovery_hashes').array().notNull().default(sql`'{}'::text[]`),
  created_at: ts('created_at').notNull().defaultNow(),
});

export const auditLog = core.table('audit_log', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  tenant_id: uuid('tenant_id').notNull(),
  actor_type: text('actor_type').notNull(),
  actor_id: uuid('actor_id'),
  entity: text('entity').notNull(),
  entity_id: uuid('entity_id'),
  action: text('action').notNull(),
  before: jsonb('before'),
  after: jsonb('after'),
  request_id: text('request_id'),
  at: ts('at').notNull().defaultNow(),
}, (t) => [index('audit_entity_idx').on(t.tenant_id, t.entity, t.entity_id), index('audit_at_idx').on(t.tenant_id, t.at)]);

export const outboxEvent = core.table('outbox_event', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  type: text('type').notNull(),
  aggregate_type: text('aggregate_type').notNull(),
  aggregate_id: uuid('aggregate_id').notNull(),
  payload: jsonb('payload').notNull(),
  actor_id: uuid('actor_id'),
  request_id: text('request_id'),
  occurred_at: ts('occurred_at').notNull().defaultNow(),
  dispatched_at: ts('dispatched_at'),
}, (t) => [index('outbox_pending_idx').on(t.occurred_at).where(sql`dispatched_at is null`)]);

export const processedEvent = core.table('processed_event', {
  consumer: text('consumer').notNull(),
  event_id: uuid('event_id').notNull(),
  tenant_id: uuid('tenant_id').notNull(),
  processed_at: ts('processed_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.consumer, t.event_id] })]);

export const backgroundJob = core.table('background_job', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  queue: text('queue').$type<'events' | 'jobs'>().notNull(),
  job_name: text('job_name').notNull(),
  dedupe_key: text('dedupe_key').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  attempts: integer('attempts').notNull().default(0),
  available_at: ts('available_at').notNull().defaultNow(),
}, (t) => [
  unique('background_job_dedupe_uq').on(t.tenant_id, t.queue, t.dedupe_key),
  index('background_job_ready_idx').on(t.queue, t.available_at, t.id),
]);

export const deadLetter = core.table('dead_letter', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  queue: text('queue').notNull(),
  job_name: text('job_name').notNull(),
  payload: jsonb('payload').notNull(),
  error: text('error').notNull(),
  attempts: integer('attempts').notNull(),
  created_at: ts('created_at').notNull().defaultNow(),
  replayed_at: ts('replayed_at'),
  discarded_at: ts('discarded_at'),
});

export const jobRun = core.table('job_run', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  kind: text('kind').notNull(),
  status: text('status').notNull().default('queued'),
  progress: integer('progress').notNull().default(0),
  total: integer('total').notNull().default(0),
  result: jsonb('result'),
  error: text('error'),
  created_by: uuid('created_by'),
  created_at: ts('created_at').notNull().defaultNow(),
  finished_at: ts('finished_at'),
});

export const file = core.table('file', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  storage_key: text('storage_key').notNull(),
  filename: text('filename').notNull(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  sha256: text('sha256').notNull(),
  scan_status: text('scan_status').notNull().default('skipped'),
  retention_until: ts('retention_until'),
  legal_hold: boolean('legal_hold').notNull().default(false),
  created_at: ts('created_at').notNull().defaultNow(),
  created_by: uuid('created_by'),
});

export const attachment = core.table('attachment', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  file_id: uuid('file_id').notNull().references(() => file.id),
  subject_type: text('subject_type').notNull(),
  subject_id: uuid('subject_id').notNull(),
  archived_at: ts('archived_at'),
  ...auditCols(),
}, (t) => [index('attachment_subject_idx').on(t.tenant_id, t.subject_type, t.subject_id)]);

export const comment = core.table('comment', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  subject_type: text('subject_type').notNull(),
  subject_id: uuid('subject_id').notNull(),
  body: text('body').notNull(),
  mentions: uuid('mentions').array().notNull().default(sql`'{}'::uuid[]`),
  ...auditCols(),
}, (t) => [index('comment_subject_idx').on(t.tenant_id, t.subject_type, t.subject_id)]);

export const notification = core.table('notification', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  user_id: uuid('user_id').notNull(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  body: text('body'),
  link: text('link'),
  read_at: ts('read_at'),
  created_at: ts('created_at').notNull().defaultNow(),
}, (t) => [index('notification_user_idx').on(t.tenant_id, t.user_id, t.created_at)]);

export const customFieldDef = core.table('custom_field_def', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  entity_type: text('entity_type').notNull(),
  key: text('key').notNull(),
  label: text('label').notNull(),
  type: text('type').notNull(),
  options: text('options').array(),
  required: boolean('required').notNull().default(false),
  archived_at: ts('archived_at'),
  ...auditCols(),
}, (t) => [unique('custom_field_uq').on(t.tenant_id, t.entity_type, t.key)]);

export const savedView = core.table('saved_view', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  owner_id: uuid('owner_id').notNull(),
  entity_type: text('entity_type').notNull(),
  name: text('name').notNull(),
  state: jsonb('state').notNull(),
  is_shared: boolean('is_shared').notNull().default(false),
  ...auditCols(),
});

export const clock = core.table('clock', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  subject_type: text('subject_type').notNull(),
  subject_id: uuid('subject_id').notNull(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  owner_id: uuid('owner_id'),
  starts_at: ts('starts_at').notNull(),
  due_at: ts('due_at').notNull(),
  warn_days: integer('warn_days').array().notNull().default(sql`'{30,7}'::int[]`),
  status: text('status').notNull().default('running'),
  next_action: text('next_action'),
  escalation: jsonb('escalation').notNull().default([]),
  next_check_at: ts('next_check_at').notNull(),
  met_at: ts('met_at'),
  rule_id: uuid('rule_id'),
  ...auditCols(),
}, (t) => [
  unique('clock_subject_uq').on(t.tenant_id, t.subject_type, t.subject_id, t.kind),
  index('clock_due_idx').on(t.next_check_at),
]);

export const clockEvent = core.table('clock_event', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  clock_id: uuid('clock_id').notNull().references(() => clock.id),
  from_status: text('from_status').notNull(),
  to_status: text('to_status').notNull(),
  note: text('note'),
  at: ts('at').notNull().defaultNow(),
});

export const importJob = core.table('import_job', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  entity_type: text('entity_type').notNull(),
  file_id: uuid('file_id').notNull().references(() => file.id),
  status: text('status').notNull(),
  headers: text('headers').array().notNull(),
  mapping: jsonb('mapping').notNull().default({}),
  counts: jsonb('counts').notNull().default({}),
  job_run_id: uuid('job_run_id'),
  ...auditCols(),
});

export const importRow = core.table('import_row', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  job_id: uuid('job_id').notNull().references(() => importJob.id),
  row_no: integer('row_no').notNull(),
  raw: jsonb('raw').notNull(),
  data: jsonb('data'),
  action: text('action'),
  errors: jsonb('errors'),
  status: text('status').notNull().default('pending'),
  entity_id: uuid('entity_id'),
  before: jsonb('before'),
  after_version: integer('after_version'),
}, (t) => [index('import_row_job_idx').on(t.job_id, t.row_no)]);

export const searchDoc = core.table('search_doc', {
  tenant_id: uuid('tenant_id'),
  entity_type: text('entity_type').notNull(),
  entity_id: uuid('entity_id').notNull(),
  title: text('title').notNull(),
  subtitle: text('subtitle'),
  tsv: tsvector('tsv').notNull(),
  owner_id: uuid('owner_id'),
  archived: boolean('archived').notNull().default(false),
}, (t) => [
  primaryKey({ columns: [t.entity_type, t.entity_id] }),
  index('search_doc_tsv_idx').using('gin', t.tsv),
]);

export const featureFlag = core.table('feature_flag', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id'),
  key: text('key').notNull(),
  enabled: boolean('enabled').notNull(),
}, (t) => [unique('feature_flag_uq').on(t.tenant_id, t.key).nullsNotDistinct()]);

/** Follow-up tasks on any supported record (8.3.4). A due date runs a `core.task` clock for the assignee. */
export const task = core.table('task', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  subject_type: text('subject_type').notNull(),
  subject_id: uuid('subject_id').notNull(),
  title: text('title').notNull(),
  assignee_id: uuid('assignee_id'),
  due_date: date('due_date', { mode: 'string' }),
  done_at: ts('done_at'),
  done_by: uuid('done_by'),
  ...auditCols(),
}, (t) => [index('task_subject_idx').on(t.subject_type, t.subject_id), index('task_assignee_open_idx').on(t.tenant_id, t.assignee_id, t.done_at)]);
