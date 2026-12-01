import type { ExportDocumentKind, ExportDocumentSnapshot, Milestone, OrderTerms, PackingChange, PackingLine, PurchaseStatus, MilestoneKey, ShipmentBooking, ShipmentState } from '@jahaaz/shared';
import { sql } from 'drizzle-orm';
import { check, customType, date, index, integer, jsonb, numeric, pgSchema, text, unique, uuid } from 'drizzle-orm/pg-core';
import { auditCols, jobRun } from './core';
import { legal_entity, location, party, product, uom } from './masters';
import { quotation, quoteRevision } from './sales';

export const ord = pgSchema('ord');
export const lgx = pgSchema('lgx');
export const doc = pgSchema('doc');

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

export const proforma = ord.table('proforma_invoice', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  quotation_id: uuid('quotation_id').notNull().unique().references(() => quotation.id),
  quote_revision_id: uuid('quote_revision_id').notNull().references(() => quoteRevision.id),
  entity_id: uuid('entity_id').notNull().references(() => legal_entity.id),
  fy: text('fy').notNull(),
  number: text('number').notNull(),
  ...auditCols(),
}, (t) => [unique('proforma_number_uq').on(t.tenant_id, t.entity_id, t.fy, t.number)]);

export const salesOrder = ord.table('sales_order', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  proforma_id: uuid('proforma_id').notNull().unique().references(() => proforma.id),
  entity_id: uuid('entity_id').notNull().references(() => legal_entity.id),
  fy: text('fy').notNull(),
  number: text('number').notNull(),
  buyer_po: text('buyer_po'),
  /** Payment plan: shares of the order total with their trigger and days (amounts are derived, D-47). */
  payment_milestones: jsonb('payment_milestones').$type<Milestone[]>(),
  /** Ports, destination and shipment conditions; printed on export documents (resolved at issue). */
  terms: jsonb('terms').$type<OrderTerms>(),
  ...auditCols(),
}, (t) => [unique('sales_order_number_uq').on(t.tenant_id, t.entity_id, t.fy, t.number)]);

export const shipment = lgx.table('shipment', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  sales_order_id: uuid('sales_order_id').notNull().unique().references(() => salesOrder.id),
  entity_id: uuid('entity_id').notNull().references(() => legal_entity.id),
  fy: text('fy').notNull(),
  number: text('number').notNull(),
  packing: jsonb('packing').$type<PackingLine[]>(),
  packing_reason: text('packing_reason'),
  marks: text('marks'),
  issue_job_id: uuid('issue_job_id').references(() => jobRun.id),
  /** Booking, routing and containers (Stage 4); null until booked. */
  booking: jsonb('booking').$type<ShipmentBooking>(),
  /** Derived from booking and milestones on every change (shipmentState). */
  state: text('state').$type<ShipmentState>().notNull().default('planned'),
  ...auditCols(),
}, (t) => [unique('shipment_number_uq').on(t.tenant_id, t.entity_id, t.fy, t.number)]);

/** What happened to a shipment and when (5.3.1, 5.3.2). One row per kind; re-recording moves the date. */
export const shipmentMilestone = lgx.table('shipment_milestone', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  shipment_id: uuid('shipment_id').notNull().references(() => shipment.id),
  kind: text('kind').$type<MilestoneKey>().notNull(),
  occurred_on: date('occurred_on').notNull(),
  note: text('note'),
  ...auditCols(),
}, (t) => [unique('shipment_milestone_kind_uq').on(t.shipment_id, t.kind)]);

/** Foreign inward remittance from a buyer (6.3.4) with its split across shipments (6.3.5). */
export const remittance = ord.table('remittance', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  received_on: date('received_on').notNull(),
  currency: text('currency').notNull(),
  amount_fc: numeric('amount_fc', { precision: 18, scale: 2 }).notNull(),
  inr_rate: numeric('inr_rate', { precision: 12, scale: 4 }).notNull(),
  bank_charges_fc: numeric('bank_charges_fc', { precision: 18, scale: 2 }).notNull().default('0'),
  reference: text('reference').notNull(),
  irm_number: text('irm_number'),
  allocations: jsonb('allocations').$type<{ shipmentId: string; amountFc: string }[]>().notNull().default(sql`'[]'::jsonb`),
  ...auditCols(),
}, (t) => [check('remittance_positive', sql`${t.amount_fc} > 0`)]);

export const tradeDocument = doc.table('document', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  shipment_id: uuid('shipment_id').notNull().references(() => shipment.id),
  entity_id: uuid('entity_id').notNull().references(() => legal_entity.id),
  kind: text('kind').$type<ExportDocumentKind>().notNull(),
  fy: text('fy').notNull(),
  number: text('number').notNull(),
  ...auditCols(),
}, (t) => [
  unique('shipment_document_kind_uq').on(t.shipment_id, t.kind),
  unique('export_document_number_uq').on(t.tenant_id, t.entity_id, t.fy, t.kind, t.number),
]);

export const documentRevision = doc.table('document_revision', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  document_id: uuid('document_id').notNull().references(() => tradeDocument.id),
  revision: integer('revision').notNull(),
  source_version: integer('source_version').notNull(),
  template_version: integer('template_version').notNull(),
  snapshot: jsonb('snapshot').$type<ExportDocumentSnapshot>().notNull(),
  changes: jsonb('changes').$type<PackingChange[]>().notNull(),
  snapshot_hash: text('snapshot_hash').notNull(),
  pdf_sha256: text('pdf_sha256').notNull(),
  ...auditCols(),
}, (t) => [
  unique('document_revision_uq').on(t.document_id, t.revision),
  unique('document_revision_source_uq').on(t.document_id, t.source_version, t.template_version),
]);

export const revisionPdf = doc.table('revision_pdf', {
  id: uuid('id').primaryKey().references(() => documentRevision.id),
  tenant_id: uuid('tenant_id').notNull(),
  bytes: bytea('bytes').notNull(),
});

/** Purchase order to a supplier (2.2.3), optionally back-to-back with a sales order. */
export const purchaseOrder = ord.table('purchase_order', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  entity_id: uuid('entity_id').notNull().references(() => legal_entity.id),
  supplier_id: uuid('supplier_id').notNull().references(() => party.id),
  sales_order_id: uuid('sales_order_id').references(() => salesOrder.id),
  delivery_location_id: uuid('delivery_location_id').notNull().references(() => location.id),
  fy: text('fy').notNull(),
  number: text('number').notNull(),
  status: text('status').$type<PurchaseStatus>().notNull(),
  expected_date: date('expected_date', { mode: 'string' }).notNull(),
  terms: text('terms'),
  cancel_reason: text('cancel_reason'),
  ...auditCols(),
}, (t) => [
  unique('purchase_order_number_uq').on(t.tenant_id, t.entity_id, t.fy, t.number),
  index('purchase_order_sales_order_idx').on(t.sales_order_id),
]);

export const purchaseOrderLine = ord.table('purchase_order_line', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  purchase_order_id: uuid('purchase_order_id').notNull().references(() => purchaseOrder.id),
  line_no: integer('line_no').notNull(),
  product_id: uuid('product_id').notNull().references(() => product.id),
  uom_id: uuid('uom_id').notNull().references(() => uom.id),
  quantity: numeric('quantity', { precision: 18, scale: 6 }).notNull(),
  unit_price: numeric('unit_price', { precision: 18, scale: 4 }).notNull(),
  gst_pct: numeric('gst_pct', { precision: 5, scale: 2 }).notNull(),
  ...auditCols(),
}, (t) => [
  unique('purchase_order_line_uq').on(t.purchase_order_id, t.line_no),
  check('purchase_order_line_quantity_positive', sql`${t.quantity} > 0`),
  check('purchase_order_line_price_nonnegative', sql`${t.unit_price} >= 0`),
]);
