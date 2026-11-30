import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import request from 'supertest';
import { signDownload } from '../src/core/files';
import { closeDb, sysDb } from '../src/db/client';
import { A_OWNER, B_OWNER, getApp, login, tenantIdOf } from './helpers';

/**
 * Stage 1 exit gate (brief rule 6, AT-01): tenant A can never read or write tenant B's data.
 * Three layers: catalogue (every table protected), raw data (RLS under the app role), and API surfaces.
 */

// Tables without tenant_id that are reachable only by the owner role (identity, platform).
const NO_TENANT_COLUMN = new Set(['core.tenant', 'core.user', 'core.session', 'core.mfa_factor']);

let A: string;
let B: string;
let pool: Pool;

/** Run SQL as the app role inside a transaction with tenant A's context, then roll back. */
async function asTenant<T>(tenantId: string, fn: (q: (s: string, p?: unknown[]) => Promise<{ rows: T[]; rowCount: number | null }>) => Promise<void>) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await fn((s, p) => c.query(s, p as unknown[]) as never);
  } finally {
    await c.query('rollback');
    c.release();
  }
}

beforeAll(async () => {
  A = await tenantIdOf('Demo Ceramica');
  B = await tenantIdOf('Isolation Tenant B');
  pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
});
afterAll(async () => {
  await pool.end();
  await (await getApp()).close();
  await closeDb();
});

describe('catalogue: every app table is protected', () => {
  it('has tenant_id with RLS enabled and forced, or is an allowlisted identity table', async () => {
    const r = await sysDb().execute<{ t: string; rls: boolean; forced: boolean; has_tenant: boolean }>(sql`
      select n.nspname || '.' || c.relname as t, c.relrowsecurity as rls, c.relforcerowsecurity as forced,
             exists (select 1 from information_schema.columns ic
                     where ic.table_schema = n.nspname and ic.table_name = c.relname and ic.column_name = 'tenant_id') as has_tenant
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('core', 'mdm', 'sales', 'ord', 'lgx', 'doc', 'inv') and c.relkind = 'r'`);
    const bad = r.rows.filter((x) => !NO_TENANT_COLUMN.has(x.t) && !(x.has_tenant && x.rls && x.forced));
    expect(bad).toEqual([]);
    expect(r.rows.length).toBeGreaterThan(40);
  });

  it('the app role cannot bypass RLS and cannot reach identity secrets', async () => {
    const r = await pool.query(`select rolbypassrls, rolsuper from pg_roles where rolname = current_user`);
    expect(r.rows[0]).toEqual({ rolbypassrls: false, rolsuper: false });
    await expect(pool.query('select * from core.session limit 1')).rejects.toThrow(/permission denied/);
    await expect(pool.query('select * from core.mfa_factor limit 1')).rejects.toThrow(/permission denied/);
  });

  it('with no tenant context the app role sees no tenant rows', async () => {
    const r = await pool.query('select count(*)::int n from mdm.buyer');
    expect(r.rows[0].n).toBe(0);
  });
});

describe('raw data: tenant A session against tenant B rows, every table', () => {
  it('cannot select, update, delete or insert tenant B rows anywhere', async () => {
    const tables = await sysDb().execute<{ s: string; t: string }>(sql`
      select table_schema s, table_name t from information_schema.columns
      where table_schema in ('core', 'mdm', 'sales', 'ord', 'lgx', 'doc', 'inv') and column_name = 'tenant_id'`);
    let tablesWithBRows = 0;
    for (const { s, t } of tables.rows) {
      const fq = `"${s}"."${t}"`;
      // No privilege at all for the app role (identity secrets) is stronger than RLS: assert and skip.
      const priv = await pool.query(`select has_table_privilege(current_user, $1, 'select') ok`, [`${s}.${t}`]);
      if (!priv.rows[0].ok) {
        await expect(pool.query(`select 1 from ${fq} limit 1`)).rejects.toThrow(/permission denied/);
        continue;
      }
      const bCount = await sysDb().execute<{ n: number }>(sql.raw(`select count(*)::int n from ${fq} where tenant_id = '${B}'`));
      if (bCount.rows[0]!.n > 0) tablesWithBRows++;
      await asTenant(A, async (q) => {
        const sel = await q(`select count(*)::int n from ${fq} where tenant_id = $1`, [B]);
        expect((sel.rows[0] as { n: number }).n, `${fq} select`).toBe(0);
        if (fq === '"core"."audit_log"') return; // append-only: no update/delete grant at all (tested below)
        const upd = await q(`update ${fq} set tenant_id = tenant_id where tenant_id = $1`, [B]);
        expect(upd.rowCount, `${fq} update`).toBe(0);
        const del = await q(`delete from ${fq} where tenant_id = $1`, [B]);
        expect(del.rowCount, `${fq} delete`).toBe(0);
      });
      // Insert a copy of one of A's rows, re-labelled as B: RLS WITH CHECK must reject it.
      const hasA = await sysDb().execute<{ n: number }>(sql.raw(`select count(*)::int n from ${fq} where tenant_id = '${A}'`));
      if (hasA.rows[0]!.n === 0 || ['audit_log', 'processed_event', 'search_doc'].includes(t)) continue;
      await asTenant(A, async (q) => {
        await expect(q(
          `insert into ${fq} select (jsonb_populate_record(null::${fq},
             to_jsonb(r) || jsonb_build_object('id', gen_random_uuid(), 'tenant_id', $1::uuid))).*
           from ${fq} r where tenant_id = $2 limit 1`, [B, A]), `${fq} insert`).rejects.toThrow(/row-level security|violates/);
      });
    }
    // The check is only meaningful if B actually has data in many tables.
    expect(tablesWithBRows).toBeGreaterThan(15);
  });

  it('audit log is append-only even for its own tenant', async () => {
    await asTenant(A, async (q) => {
      await expect(q('update core.audit_log set action = $1 where tenant_id = $2', ['x', A])).rejects.toThrow(/permission denied/);
    });
    await asTenant(A, async (q) => {
      await expect(q('delete from core.audit_log where tenant_id = $1', [A])).rejects.toThrow(/permission denied/);
    });
  });
});

describe('API surfaces: tenant A user against tenant B ids', () => {
  it('get, update, archive, list, search, audit, comments, export and file URLs never expose B', async () => {
    const b = await login(B_OWNER);
    const bBuyer = (await b.get('/v1/masters/buyer').expect(200)).body.rows[0];
    expect(bBuyer.legal_name).toBe('Tenant B Secret Buyer GmbH');
    const pdf = Buffer.from('%PDF-1.4 tenant b secret');
    const bFile = await b.post('/v1/files').attach('file', pdf, 'b-secret.pdf').expect(201);

    const a = await login(A_OWNER);
    await a.get(`/v1/masters/buyer/${bBuyer.id}`).expect(404);
    await a.patch(`/v1/masters/buyer/${bBuyer.id}`).send({ city: 'Hacked', version: bBuyer.version }).expect(404);
    await a.post(`/v1/masters/buyer/${bBuyer.id}/archive`).send({ reason: 'cross-tenant attempt' }).expect(404);
    const list = await a.get('/v1/masters/buyer?pageSize=500').expect(200);
    expect(list.body.rows.map((r: { id: string }) => r.id)).not.toContain(bBuyer.id);
    const search = await a.get('/v1/search?q=Secret%20Buyer').expect(200);
    expect(JSON.stringify(search.body)).not.toContain('Tenant B');
    const audit = await a.get(`/v1/audit/record?entity=mdm.buyer&id=${bBuyer.id}`).expect(200);
    expect(audit.body).toEqual([]);
    const comments = await a.get(`/v1/comments?subjectType=mdm.buyer&subjectId=${bBuyer.id}`).expect(200);
    expect(comments.body).toEqual([]);
    const csv = await a.get('/v1/masters/buyer/export.csv').expect(200);
    expect(csv.text).not.toContain('Tenant B');
    await a.get(`/v1/files/${bFile.body.id}/url`).expect(404);
    const { url } = (await b.get(`/v1/files/${bFile.body.id}/url`).expect(200)).body;
    const download = (url as string).replace(/^\/api/, '');
    const retrieved = await b.get(download).expect(200).expect('content-disposition', 'attachment; filename="b-secret.pdf"');
    expect(retrieved.body).toEqual(pdf);
    await a.get(download).expect(404);
    await request((await getApp()).getHttpServer()).get(download).expect(401);
    const expired = Math.floor(Date.now() / 1000) - 1;
    const badLink = `/v1/files/${bFile.body.id}/download?exp=${expired}&sig=${signDownload(bFile.body.id, expired)}`;
    await b.get(badLink).expect(403);
    // Switching into a tenant you are not a member of is refused.
    await a.post('/v1/auth/switch-tenant').send({ tenantId: B }).expect(404);
  });
});
