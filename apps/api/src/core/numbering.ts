import { sql } from 'drizzle-orm';
import { db } from './context';
import { badRequest } from './errors';

/**
 * Next document number for (entity, doc type, FY) — BR-01. The row-locked UPDATE … RETURNING runs in the
 * caller's transaction, so concurrent issuers serialise on the series row and a rollback releases the number.
 */
export async function nextNumber(entityId: string, docType: string, fy: string): Promise<string> {
  const r = await db().execute<{ prefix: string; padding: number; suffix: string | null; n: number }>(sql`
    update core.number_series set next_value = next_value + 1, updated_at = now(), version = version + 1
    where legal_entity_id = ${entityId} and doc_type = ${docType} and fy = ${fy} and archived_at is null
    returning prefix, padding, suffix, next_value - 1 as n`);
  const row = r.rows[0];
  if (!row) throw badRequest(`No number series for ${docType} in FY ${fy}. Add one under Company setup → Number series.`);
  return `${row.prefix}${String(row.n).padStart(row.padding, '0')}${row.suffix ?? ''}`;
}
