import type { ExportDocumentKind, ExportDocumentSnapshot, Milestone, OrderTerms, PackingChange, PackingLine } from '@jahaaz/shared';
import { customType, integer, jsonb, pgSchema, text, unique, uuid } from 'drizzle-orm/pg-core';
import { auditCols, jobRun } from './core';
import { legal_entity } from './masters';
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
  ...auditCols(),
}, (t) => [unique('shipment_number_uq').on(t.tenant_id, t.entity_id, t.fy, t.number)]);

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
