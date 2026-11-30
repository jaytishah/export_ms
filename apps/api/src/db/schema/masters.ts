import { sql } from 'drizzle-orm';
import { boolean, date, index, integer, jsonb, numeric, text, unique, uuid, type PgTableWithColumns } from 'drizzle-orm/pg-core';
import { MASTERS, MASTER_KINDS, type Field, type MasterKind, type MasterSpec } from '@jahaaz/shared';
import { auditCols, core, mdm, ts } from './core';

// Master tables are generated from the shared registry so the spec is the single source
// for columns, validation and forms. Field key = column name.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyTable = PgTableWithColumns<any>;
export const masterTables = {} as Record<MasterKind, AnyTable>;

function column(f: Field) {
  const c = (() => {
    switch (f.type) {
      case 'int': return integer(f.key);
      case 'decimal': return numeric(f.key, { precision: 18, scale: f.scale ?? 4 });
      case 'date': return date(f.key, { mode: 'string' });
      case 'bool': return boolean(f.key).notNull().default(false);
      case 'tags': return text(f.key).array().notNull().default(sql`'{}'::text[]`);
      case 'ref': return uuid(f.key).references(() => masterTables[f.ref as MasterKind].id);
      case 'json': return jsonb(f.key);
      default: return text(f.key);
    }
  })();
  return f.required && f.type !== 'bool' && f.type !== 'tags' ? (c as ReturnType<typeof text>).notNull() : c;
}

function buildTable(spec: MasterSpec): AnyTable {
  const cols: Record<string, unknown> = {
    id: uuid('id').primaryKey(),
    tenant_id: spec.global ? uuid('tenant_id') : uuid('tenant_id').notNull(),
  };
  if (spec.ownable) cols.owner_id = uuid('owner_id');
  for (const f of spec.fields) cols[f.key] = column(f);
  Object.assign(cols, {
    custom: jsonb('custom').notNull().default({}),
    archived_at: ts('archived_at'),
    archive_reason: text('archive_reason'),
    ...auditCols(),
  });
  const schema = spec.schema === 'core' ? core : mdm;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (schema.table as any)(spec.table, cols, (t: any) => [
    index(`${spec.table}_tenant_idx`).on(t.tenant_id),
    ...(spec.unique ?? []).map((u, i) =>
      unique(`${spec.table}_uq${i}`).on(t.tenant_id, ...u.map((k) => t[k])).nullsNotDistinct()),
  ]);
}

for (const k of MASTER_KINDS) masterTables[k] = buildTable(MASTERS[k] as MasterSpec);

// Named exports so drizzle-kit discovers every table.
export const {
  legal_entity, gst_registration, lut, exporter_licence, bank_account, location, signatory, number_series,
  buyer, buyer_address, contact, party, product, pack_config, hs_code, uom, country, port, currency, fx_rate,
  term, container_type, rule, pipeline_stage,
} = masterTables;
