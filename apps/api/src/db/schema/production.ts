import { sql } from 'drizzle-orm';
import { check, date, index, integer, numeric, pgSchema, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { auditCols, ts } from './core';
import { legal_entity, location, party, product } from './masters';
import { salesOrder } from './trade';

export const mfg = pgSchema('mfg');

/**
 * Bill of materials (3.2.2): a versioned recipe for `output_qty` of a product. Saving a change makes a new
 * draft version; activating it supersedes the previous active one, so at most one is active per product
 * (partial unique index) and work orders keep pointing at the version they were made with.
 */
export const bom = mfg.table('bom', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  product_id: uuid('product_id').notNull().references(() => product.id),
  bom_version: integer('bom_version').notNull(),
  status: text('status').$type<'draft' | 'active' | 'superseded'>().notNull().default('draft'),
  output_qty: numeric('output_qty', { precision: 18, scale: 6 }).notNull(),
  scrap_pct: numeric('scrap_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  note: text('note'),
  activated_at: ts('activated_at'),
  ...auditCols(),
}, (t) => [
  uniqueIndex('bom_product_version_uq').on(t.tenant_id, t.product_id, t.bom_version),
  uniqueIndex('bom_one_active_uq').on(t.tenant_id, t.product_id).where(sql`${t.status} = 'active'`),
  check('bom_output_positive', sql`${t.output_qty} > 0`),
]);

export const bomLine = mfg.table('bom_line', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  bom_id: uuid('bom_id').notNull().references(() => bom.id),
  line_no: integer('line_no').notNull(),
  component_id: uuid('component_id').notNull().references(() => product.id),
  quantity: numeric('quantity', { precision: 18, scale: 6 }).notNull(),
  scrap_pct: numeric('scrap_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  substitute_id: uuid('substitute_id').references(() => product.id),
  ...auditCols(),
}, (t) => [index('bom_line_bom_idx').on(t.bom_id), check('bom_line_qty_positive', sql`${t.quantity} > 0`)]);

/** Work order (3.2.4): make planned_qty of a product at a plant from a fixed BOM version. */
export const workOrder = mfg.table('work_order', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  entity_id: uuid('entity_id').notNull().references(() => legal_entity.id),
  fy: text('fy').notNull(),
  number: text('number').notNull(),
  status: text('status').$type<'draft' | 'released' | 'completed' | 'cancelled'>().notNull().default('draft'),
  product_id: uuid('product_id').notNull().references(() => product.id),
  bom_id: uuid('bom_id').notNull().references(() => bom.id),
  location_id: uuid('location_id').notNull().references(() => location.id),
  sales_order_id: uuid('sales_order_id').references(() => salesOrder.id),
  planned_qty: numeric('planned_qty', { precision: 18, scale: 6 }).notNull(),
  due_on: date('due_on', { mode: 'string' }).notNull(),
  note: text('note'),
  cancel_reason: text('cancel_reason'),
  released_at: ts('released_at'),
  completed_at: ts('completed_at'),
  ...auditCols(),
}, (t) => [
  uniqueIndex('work_order_number_uq').on(t.tenant_id, t.entity_id, t.number),
  index('work_order_status_idx').on(t.tenant_id, t.status),
  check('work_order_planned_positive', sql`${t.planned_qty} > 0`),
]);

/** Output reported against a work order (3.2.5): good quantity enters stock; scrap is recorded with a reason. */
export const productionReport = mfg.table('production_report', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  work_order_id: uuid('work_order_id').notNull().references(() => workOrder.id),
  produced_qty: numeric('produced_qty', { precision: 18, scale: 6 }).notNull(),
  scrap_qty: numeric('scrap_qty', { precision: 18, scale: 6 }).notNull().default('0'),
  batch: text('batch'),
  scrap_reason: text('scrap_reason'),
  ...auditCols(),
}, (t) => [
  index('production_report_wo_idx').on(t.work_order_id),
  check('production_report_quantities', sql`${t.produced_qty} >= 0 and ${t.scrap_qty} >= 0 and ${t.produced_qty} + ${t.scrap_qty} > 0`),
]);

/**
 * Quality inspection of a lot (3.3.4): sample against an accept/reject plan, defects by class, verdict. A failed
 * inspection puts the lot on QC hold.
 */
export const qcInspection = mfg.table('qc_inspection', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  stage: text('stage').$type<'incoming' | 'in_process' | 'pre_shipment'>().notNull(),
  product_id: uuid('product_id').notNull().references(() => product.id),
  location_id: uuid('location_id').notNull().references(() => location.id),
  batch: text('batch'),
  work_order_id: uuid('work_order_id').references(() => workOrder.id),
  lot_size: integer('lot_size').notNull(),
  sample_size: integer('sample_size').notNull(),
  accept_no: integer('accept_no').notNull(),
  critical: integer('critical').notNull().default(0),
  major: integer('major').notNull().default(0),
  minor: integer('minor').notNull().default(0),
  result: text('result').$type<'pass' | 'fail'>().notNull(),
  reasons: text('reasons').array().notNull().default(sql`'{}'`),
  note: text('note'),
  ...auditCols(),
}, (t) => [
  index('qc_inspection_lot_idx').on(t.tenant_id, t.product_id, t.batch),
  check('qc_inspection_sizes', sql`${t.lot_size} > 0 and ${t.sample_size} > 0 and ${t.sample_size} <= ${t.lot_size} and ${t.accept_no} >= 0`),
]);

/**
 * QC hold (3.3.5, BR-15): while active, the lot at that location cannot be issued, transferred, reserved or
 * adjusted down. A batchless hold covers every batch. Released back to stock, or rejected and written off.
 */
export const qcHold = mfg.table('qc_hold', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  product_id: uuid('product_id').notNull().references(() => product.id),
  location_id: uuid('location_id').notNull().references(() => location.id),
  batch: text('batch'),
  inspection_id: uuid('inspection_id').references(() => qcInspection.id),
  reason: text('reason').notNull(),
  status: text('status').$type<'active' | 'released' | 'rejected'>().notNull().default('active'),
  decision_note: text('decision_note'),
  decided_at: ts('decided_at'),
  decided_by: uuid('decided_by'),
  ...auditCols(),
}, (t) => [index('qc_hold_place_idx').on(t.tenant_id, t.product_id, t.location_id, t.status)]);

/** Job-work order (3.3.1): material sent to a job worker for a process and returned processed. */
export const jobWork = mfg.table('job_work_order', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  entity_id: uuid('entity_id').notNull().references(() => legal_entity.id),
  fy: text('fy').notNull(),
  number: text('number').notNull(),
  status: text('status').$type<'open' | 'closed'>().notNull().default('open'),
  party_id: uuid('party_id').notNull().references(() => party.id),
  process: text('process').notNull(),
  input_product_id: uuid('input_product_id').notNull().references(() => product.id),
  output_product_id: uuid('output_product_id').notNull().references(() => product.id),
  location_id: uuid('location_id').notNull().references(() => location.id),
  goods_kind: text('goods_kind').$type<'input' | 'capital_goods'>().notNull().default('input'),
  yield_pct: numeric('yield_pct', { precision: 5, scale: 2 }).notNull(),
  allowed_wastage_pct: numeric('allowed_wastage_pct', { precision: 5, scale: 2 }).notNull().default('0'),
  rate_per_unit: numeric('rate_per_unit', { precision: 18, scale: 4 }).notNull().default('0'),
  note: text('note'),
  ...auditCols(),
}, (t) => [
  uniqueIndex('job_work_number_uq').on(t.tenant_id, t.entity_id, t.number),
  check('job_work_yield', sql`${t.yield_pct} > 0 and ${t.yield_pct} <= 100`),
]);

/** Challans out and returns in against a job-work order (3.3.2). Stock moves are in inv.stock_entry. */
export const jobWorkMovement = mfg.table('job_work_movement', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  job_work_id: uuid('job_work_id').notNull().references(() => jobWork.id),
  kind: text('kind').$type<'sent' | 'processed' | 'unprocessed' | 'wastage'>().notNull(),
  quantity: numeric('quantity', { precision: 18, scale: 6 }).notNull(),
  batch: text('batch'),
  challan: text('challan'),
  moved_on: date('moved_on', { mode: 'string' }).notNull(),
  due_on: date('due_on', { mode: 'string' }),
  ...auditCols(),
}, (t) => [
  index('job_work_movement_order_idx').on(t.job_work_id),
  check('job_work_movement_positive', sql`${t.quantity} > 0`),
]);
