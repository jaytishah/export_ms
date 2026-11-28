import { sql } from 'drizzle-orm';
import { check, index, integer, numeric, pgSchema, text, unique, uuid } from 'drizzle-orm/pg-core';
import { auditCols } from './core';
import { buyer, product, uom } from './masters';

export const sales = pgSchema('sales');

export const opportunity = sales.table('opportunity', {
  id: uuid('id').primaryKey(),
  tenant_id: uuid('tenant_id').notNull(),
  buyer_id: uuid('buyer_id').notNull().references(() => buyer.id),
  owner_id: uuid('owner_id').notNull(),
  title: text('title').notNull(),
  notes: text('notes'),
  ...auditCols(),
}, (t) => [index('opportunity_tenant_created_idx').on(t.tenant_id, t.created_at)]);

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
