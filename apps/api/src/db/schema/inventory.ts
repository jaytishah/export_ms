import { sql } from 'drizzle-orm';
import { check, date, index, integer, numeric, pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { auditCols, ts } from './core';
import { legal_entity, location, product, uom } from './masters';
import { purchaseOrder, purchaseOrderLine, salesOrder } from './trade';

export const inv = pgSchema('inv');

/** Goods receipt note against a purchase order (2.2.4). */
export const goodsReceipt = inv.table('goods_receipt', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  entity_id: uuid('entity_id').notNull().references(() => legal_entity.id),
  purchase_order_id: uuid('purchase_order_id').notNull().references(() => purchaseOrder.id),
  location_id: uuid('location_id').notNull().references(() => location.id),
  fy: text('fy').notNull(),
  number: text('number').notNull(),
  received_on: date('received_on', { mode: 'string' }).notNull(),
  supplier_challan: text('supplier_challan'),
  ...auditCols(),
}, (t) => [index('goods_receipt_po_idx').on(t.purchase_order_id)]);

export const goodsReceiptLine = inv.table('goods_receipt_line', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  goods_receipt_id: uuid('goods_receipt_id').notNull().references(() => goodsReceipt.id),
  line_no: integer('line_no').notNull(),
  po_line_id: uuid('po_line_id').notNull().references(() => purchaseOrderLine.id),
  product_id: uuid('product_id').notNull().references(() => product.id),
  uom_id: uuid('uom_id').notNull().references(() => uom.id),
  received_qty: numeric('received_qty', { precision: 18, scale: 6 }).notNull(),
  accepted_qty: numeric('accepted_qty', { precision: 18, scale: 6 }).notNull(),
  reject_reason: text('reject_reason'),
  batch: text('batch'),
  ...auditCols(),
}, (t) => [
  index('goods_receipt_line_po_line_idx').on(t.po_line_id),
  check('goods_receipt_line_quantities', sql`${t.accepted_qty} >= 0 and ${t.accepted_qty} <= ${t.received_qty}`),
]);

/** Insert-only stock ledger (3.1.1): every movement is a signed quantity; balance is the sum. Corrections are new entries. */
export const stockEntry = inv.table('stock_entry', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  product_id: uuid('product_id').notNull().references(() => product.id),
  location_id: uuid('location_id').notNull().references(() => location.id),
  batch: text('batch'),
  quantity: numeric('quantity', { precision: 18, scale: 6 }).notNull(),
  kind: text('kind').$type<'receipt' | 'adjustment' | 'issue' | 'transfer' | 'production' | 'job_work'>().notNull(),
  ref_type: text('ref_type').notNull(),
  ref_id: uuid('ref_id').notNull(),
  /** Why the stock moved (required for adjustments and transfers). */
  note: text('note'),
  created_at: ts('created_at').notNull().default(sql`now()`),
  created_by: uuid('created_by'),
}, (t) => [
  index('stock_entry_balance_idx').on(t.tenant_id, t.product_id, t.location_id),
  check('stock_entry_nonzero', sql`${t.quantity} <> 0`),
]);

/**
 * Stock held for a sales order (2.1.5). Active while released_at is null; available stock is the ledger
 * balance minus active reservations, so adjustments, transfers and other orders cannot take it.
 */
export const stockReservation = inv.table('stock_reservation', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  sales_order_id: uuid('sales_order_id').notNull().references(() => salesOrder.id),
  product_id: uuid('product_id').notNull().references(() => product.id),
  location_id: uuid('location_id').notNull().references(() => location.id),
  batch: text('batch'),
  quantity: numeric('quantity', { precision: 18, scale: 6 }).notNull(),
  released_at: ts('released_at'),
  released_by: uuid('released_by'),
  ...auditCols(),
}, (t) => [
  index('stock_reservation_place_idx').on(t.tenant_id, t.product_id, t.location_id),
  index('stock_reservation_order_idx').on(t.sales_order_id),
  check('stock_reservation_positive', sql`${t.quantity} > 0`),
]);

/**
 * Cycle or physical count (3.1.3): book quantities are frozen per product and batch when the sheet is opened;
 * counted quantities are entered, and posting turns each difference into an adjustment. Variances beyond the
 * tolerance need an explicit approval with a reason.
 */
export const stockCount = inv.table('stock_count', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  location_id: uuid('location_id').notNull().references(() => location.id),
  status: text('status').$type<'open' | 'posted' | 'cancelled'>().notNull().default('open'),
  tolerance_pct: numeric('tolerance_pct', { precision: 5, scale: 2 }).notNull().default('0.5'),
  note: text('note'),
  approval_note: text('approval_note'),
  posted_at: ts('posted_at'),
  posted_by: uuid('posted_by'),
  ...auditCols(),
}, (t) => [index('stock_count_place_idx').on(t.tenant_id, t.location_id, t.status)]);

export const stockCountLine = inv.table('stock_count_line', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  count_id: uuid('count_id').notNull().references(() => stockCount.id),
  product_id: uuid('product_id').notNull().references(() => product.id),
  batch: text('batch'),
  book_qty: numeric('book_qty', { precision: 18, scale: 6 }).notNull(),
  counted_qty: numeric('counted_qty', { precision: 18, scale: 6 }),
  ...auditCols(),
}, (t) => [
  index('stock_count_line_count_idx').on(t.count_id),
  check('stock_count_line_counted_nonnegative', sql`${t.counted_qty} is null or ${t.counted_qty} >= 0`),
]);
