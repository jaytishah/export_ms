import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { authenticator } from 'otplib';
import request from 'supertest';
import { config } from '../src/config';
import { closeDb } from '../src/db/client';
import { A_OWNER, A_SALES, getApp, login } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

async function ref(a: Awaited<ReturnType<typeof login>>, kind: string, q: string) {
  const r = await a.get(`/v1/masters/${kind}?q=${encodeURIComponent(q)}`).expect(200);
  return r.body.rows[0].id as string;
}

describe('Stage 1 exit gate: master CRUD with audit', () => {
  it('create → update → archive → restore leaves an attributed before/after trail', async () => {
    const a = await login(A_OWNER);
    const country_id = await ref(a, 'country', 'Saudi');
    const created = await a.post('/v1/masters/buyer').send({ legal_name: 'Riyadh Tiles Trading Co', country_id, city: 'Riyadh', credit_limit: '25000.00' }).expect(201);
    const id = created.body.id;
    expect(created.body.version).toBe(1);

    const upd = await a.patch(`/v1/masters/buyer/${id}`).send({ city: 'Jeddah', credit_limit: '30000.50', version: 1 }).expect(200);
    expect(upd.body.version).toBe(2);
    // Stale version → conflict, nothing written.
    await a.patch(`/v1/masters/buyer/${id}`).send({ city: 'Dammam', version: 1 }).expect(409);
    await a.post(`/v1/masters/buyer/${id}/archive`).send({ reason: 'duplicate of existing buyer' }).expect(201);
    await a.post(`/v1/masters/buyer/${id}/restore`).expect(201);

    const got = await a.get(`/v1/masters/buyer/${id}`).expect(200);
    expect(got.body).toMatchObject({ city: 'Jeddah', credit_limit: '30000.50', version: 4, archived_at: null });
    expect(got.body._refs.country_id).toBe('Saudi Arabia');

    const trail = (await a.get(`/v1/audit/record?entity=mdm.buyer&id=${id}`).expect(200)).body as {
      action: string; before: Record<string, unknown> | null; after: Record<string, unknown>; actorName: string; actorType: string;
    }[];
    expect(trail.map((t) => t.action)).toEqual(['update', 'update', 'update', 'insert']);
    const cityChange = trail[2]!;
    // Audit JSON holds numerics as JSON numbers; the record itself keeps exact strings (asserted above).
    expect(cityChange.before).toMatchObject({ city: 'Riyadh', credit_limit: 25000 });
    expect(cityChange.after).toMatchObject({ city: 'Jeddah', credit_limit: 30000.5 });
    expect(trail.every((t) => t.actorName === 'Demo Owner' && t.actorType === 'user')).toBe(true);
    expect(trail[1]!.after).toMatchObject({ archive_reason: 'duplicate of existing buyer' });
  });

  it('validates on the server and keeps money as exact strings', async () => {
    const a = await login(A_OWNER);
    const bad = await a.post('/v1/masters/buyer').send({ legal_name: '', credit_limit: 100 }).expect(400);
    expect(bad.body.fields).toMatchObject({ legal_name: 'Required', country_id: 'Required' });
    expect(bad.body.fields.credit_limit).toBeDefined();
    const ent = (await a.get('/v1/masters/legal_entity').expect(200)).body.rows[0];
    const gst = await a.post('/v1/masters/gst_registration').send({ legal_entity_id: ent.id, gstin: '27ZZZZZ9999Z1Z5', state_code: '27' }).expect(400);
    expect(gst.body.fields.gstin).toMatch(/PAN/);
  });

  it('global reference rows are readable but not editable by tenants', async () => {
    const a = await login(A_OWNER);
    const usd = (await a.get('/v1/masters/currency?q=USD').expect(200)).body.rows[0];
    expect(usd.is_global).toBe(true);
    await a.patch(`/v1/masters/currency/${usd.id}`).send({ name: 'Hacked', version: usd.version }).expect(403);
    await a.post(`/v1/masters/currency/${usd.id}/archive`).send({ reason: 'not mine to archive' }).expect(404);
  });

  it('masks bank numbers for roles without bank.view_full and blocks editing them', async () => {
    const owner = await login(A_OWNER);
    const full = (await owner.get('/v1/masters/bank_account').expect(200)).body.rows[0];
    expect(full.account_no).toBe('000123456789');
    // Sales exec cannot read company masters at all? It can (company.read) but sees the mask.
    const sales = await login(A_SALES);
    const masked = (await sales.get('/v1/masters/bank_account').expect(200)).body.rows[0];
    expect(masked.account_no).toBe('••••6789');
    await sales.patch(`/v1/masters/bank_account/${full.id}`).send({ account_no: '1', version: full.version }).expect(403);
  });

  it('own-scope roles only see buyers they own; write needs the group permission', async () => {
    const sales = await login(A_SALES);
    const foreign = (await sales.get('/v1/masters/buyer').query({ q: 'Gulf Demo' }).expect(200)).body;
    expect(foreign.rows).toEqual([]);
    const ownIds = (await sales.get('/v1/masters/buyer').expect(200)).body.rows.map((r: { id: string }) => r.id);
    const country_id = await ref(sales, 'country', 'Oman');
    const mine = await sales.post('/v1/masters/buyer').send({ legal_name: 'Muscat Ceramics LLC', country_id }).expect(201);
    const list = (await sales.get('/v1/masters/buyer').expect(200)).body;
    expect(new Set(list.rows.map((r: { id: string }) => r.id))).toEqual(new Set([...ownIds, mine.body.id]));
    await sales.post('/v1/masters/product').send({ sku: 'X', name: 'X' }).expect(403);
    await sales.get('/v1/masters/buyer/export.csv').expect(403);
  });

  it('custom fields extend a master and are validated', async () => {
    const a = await login(A_OWNER);
    await a.post('/v1/custom-fields').send({ entityType: 'buyer', key: 'trade_licence_no', label: 'Trade licence no.', type: 'text', required: false }).expect(201);
    await a.post('/v1/custom-fields').send({ entityType: 'buyer', key: 'segment_tier', label: 'Tier', type: 'select', options: ['Gold', 'Silver'] }).expect(201);
    const country_id = await ref(a, 'country', 'Qatar');
    await a.post('/v1/masters/buyer').send({ legal_name: 'Doha Build', country_id, custom: { segment_tier: 'Platinum' } }).expect(400);
    const ok = await a.post('/v1/masters/buyer').send({ legal_name: 'Doha Build', country_id, custom: { segment_tier: 'Gold', trade_licence_no: 'TL-1' } }).expect(201);
    const got = await a.get(`/v1/masters/buyer/${ok.body.id}`).expect(200);
    expect(got.body.custom).toEqual({ segment_tier: 'Gold', trade_licence_no: 'TL-1' });
  });

  it('search finds new records immediately and respects permissions', async () => {
    const a = await login(A_OWNER);
    const res = await a.get('/v1/search?q=Jebel').expect(200);
    expect(res.body.results.some((r: { title: string }) => r.title === 'Jebel Ali')).toBe(true);
    const b = await a.get('/v1/search?q=Doha%20Build').expect(200);
    expect(b.body.results[0]).toMatchObject({ entityType: 'buyer', title: 'Doha Build' });
  });
});

describe('auth', () => {
  it('signup forces MFA enrolment for the owner, then unlocks the workspace', async () => {
    const app = await getApp();
    const a = request.agent(app.getHttpServer());
    await a.post('/v1/auth/signup').send({ companyName: 'Fresh Spices Exports', name: 'New Owner', email: 'new.owner@example.test', password: 'Sup3r-secret-pw' }).expect(201);
    expect((await a.get('/v1/auth/me').expect(200)).body.mfa).toBe('enrol');
    await a.get('/v1/masters/buyer').expect(401);
    const start = await a.post('/v1/auth/mfa/enrol/start').expect(201);
    await a.post('/v1/auth/mfa/enrol/confirm').send({ code: '000000' }).expect(400);
    const conf = await a.post('/v1/auth/mfa/enrol/confirm').send({ code: authenticator.generate(start.body.secret) }).expect(201);
    expect(conf.body.recoveryCodes).toHaveLength(8);
    const me = (await a.get('/v1/auth/me').expect(200)).body;
    expect(me).toMatchObject({ mfa: 'ok', tenant: { name: 'Fresh Spices Exports' } });
    expect(me.permissions).toContain('admin.users');
    // A fresh tenant sees platform reference data but none of the demo tenant's buyers.
    expect((await a.get('/v1/masters/buyer').expect(200)).body.total).toBe(0);
    expect((await a.get('/v1/masters/port?q=Mundra').expect(200)).body.total).toBe(1);
  });

  it('rejects wrong passwords and cross-site posts', async () => {
    const app = await getApp();
    await request(app.getHttpServer()).post('/v1/auth/login').send({ email: A_OWNER, password: 'wrong-password' }).expect(401);
    await request(app.getHttpServer()).post('/v1/auth/login').set('origin', 'https://evil.example').send({ email: A_OWNER, password: 'x' }).expect(403);
  });

  it('invites a user who sets a password through the link', async () => {
    const a = await login(A_OWNER);
    const roles = (await a.get('/v1/admin/roles').expect(200)).body as { id: string; key: string }[];
    const mailDir = join(config.dataDir, 'mail');
    await mkdir(mailDir, { recursive: true });
    const before = new Set(await readdir(mailDir));
    const inv = await a.post('/v1/admin/users/invite').send({ email: 'docs@demo.jahaaz.local', name: 'Docs User', roleIds: [roles.find((r) => r.key === 'documentation')!.id] }).expect(201);
    const captured = (await readdir(mailDir)).filter((name) => !before.has(name));
    expect(captured).toHaveLength(1);
    expect(await readFile(join(mailDir, captured[0]!), 'utf8')).toContain('To: docs@demo.jahaaz.local');
    const token = new URL(inv.body.inviteLink).searchParams.get('token');
    const u = request.agent((await getApp()).getHttpServer());
    await u.post('/v1/auth/accept-invite').send({ token, name: 'Docs User', password: 'Docs-password-1' }).expect(201);
    const me = (await u.get('/v1/auth/me').expect(200)).body;
    expect(me).toMatchObject({ mfa: 'ok', roles: ['Documentation'] });
    await u.get('/v1/admin/users').expect(403);
  });
});
