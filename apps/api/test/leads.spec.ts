import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { LeadList } from '@jahaaz/shared';
import { closeDb } from '../src/db/client';
import { A_OWNER, A_SALES, B_OWNER, first, getApp, login } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

describe('leads inbox (Stage 6)', () => {
  it('captures from every channel, scores, de-duplicates, works and converts leads, with isolation', async () => {
    const owner = await login(A_OWNER);
    await owner.post('/v1/leads').send({ source: 'manual', name: 'No contact' }).expect(400);
    const { body: a } = await owner.post('/v1/leads').send({
      source: 'indiamart', name: 'Omar Haddad', company: 'Gulf Build LLC', email: 'Omar@GulfBuild.example', phone: '+971 4 000 1111', country: 'ae',
      productInterest: 'Porcelain tiles 600x600', message: 'Importer. Please send your CIF price and samples.', tags: ['gcc'],
    }).expect(201);
    expect(a.duplicate).toBe(false);
    const again = (await owner.post('/v1/leads').send({ source: 'whatsapp', name: 'Omar', email: 'omar@gulfbuild.example', message: 'Following up' }).expect(201)).body;
    expect(again).toEqual({ id: a.id, duplicate: true });

    const bulk = (await owner.post('/v1/leads/bulk').send({ rows: [
      { source: 'trade_fair', name: 'Katrin Vogel', email: 'katrin@hst.example' }, { source: 'csv', name: 'x' },
    ] }).expect(201)).body;
    expect(bulk.added).toBe(1);
    expect(bulk.results[1].error).toBeTruthy();

    const list: LeadList = (await owner.get('/v1/leads').expect(200)).body;
    const omar = list.rows.find((r) => r.id === a.id)!;
    expect(omar).toMatchObject({ source: 'indiamart', status: 'new', email: 'omar@gulfbuild.example', country: 'AE' });
    expect(omar.intent).toBeGreaterThanOrEqual(65);
    expect(omar.notes.at(-1)!.text).toMatch(/whatsapp/);
    expect(list.bySource.indiamart).toBeGreaterThanOrEqual(1);
    expect((await owner.get('/v1/leads').query({ source: 'trade_fair' }).expect(200)).body.rows.every((r: { source: string }) => r.source === 'trade_fair')).toBe(true);

    await owner.patch(`/v1/leads/${a.id}`).send({ version: 99, status: 'contacted' }).expect(409);
    await owner.patch(`/v1/leads/${a.id}`).send({ version: omar.version, status: 'qualified', note: 'Called, wants 2 x 40HC' }).expect(200);
    const { body: conv } = await owner.post(`/v1/leads/${a.id}/convert`).send({ countryId: await first(owner, 'country', 'United Arab Emirates') }).expect(201);
    expect((await owner.get(`/v1/masters/buyer/${conv.buyerId}`).expect(200)).body.legal_name).toBe('Gulf Build LLC');
    await owner.post(`/v1/leads/${a.id}/convert`).send({ countryId: await first(owner, 'country', 'United Arab Emirates') }).expect(409);

    // Public form: routes to the workspace, refuses unknown forms, swallows the spam trap.
    const [form] = (await owner.get('/v1/leads/forms').expect(200)).body;
    const anon = request((await getApp()).getHttpServer());
    await anon.post(`/v1/public/lead-forms/${form.id}`).send({ name: 'Web Visitor', email: 'visitor@buyer.example', message: 'Need a quotation' }).expect(201);
    await anon.post(`/v1/public/lead-forms/${form.id}`).send({ name: 'Bot', email: 'bot@spam.example', website: 'http://spam' }).expect(201);
    await anon.post('/v1/public/lead-forms/0190d2f0-0000-7000-8000-000000000001').send({ name: 'Lost', email: 'l@x.example' }).expect(404);
    const web = (await owner.get('/v1/leads').query({ source: 'website' }).expect(200)).body.rows;
    expect(web.map((r: { email: string }) => r.email)).toContain('visitor@buyer.example');
    expect(web.map((r: { email: string }) => r.email)).not.toContain('bot@spam.example');

    expect((await (await login(B_OWNER)).get('/v1/leads').expect(200)).body.rows.some((r: { id: string }) => r.id === a.id)).toBe(false);
    await (await login(B_OWNER)).patch(`/v1/leads/${a.id}`).send({ version: 1, status: 'lost' }).expect(404);
    expect((await (await login(A_SALES)).get('/v1/leads').expect(200)).body.total).toBeGreaterThan(0);
  });

  it('runs automation rules on new leads: round-robin owner, tags, stage, task, and logs them', async () => {
    const owner = await login(A_OWNER);
    const me = (await owner.get('/v1/auth/me').expect(200)).body;
    const people = (await owner.get('/v1/people').expect(200)).body as { userId: string; name: string }[];
    const ids = people.map((p) => p.userId).slice(0, 2);
    await owner.post('/v1/leads/rules').send({ name: 'Nothing', actions: {} }).expect(400);
    const { body: rule } = await owner.post('/v1/leads/rules').send({
      name: 'Hot portal leads', conditions: { sources: ['indiamart', 'alibaba'], keyword: 'price' },
      actions: { assignTo: ids, addTags: ['hot'], setStatus: 'contacted', taskTitle: 'Call back', taskDueDays: 1 },
    }).expect(201);
    const one = (await owner.post('/v1/leads').send({ source: 'indiamart', name: 'Rule One', email: 'one@rules.example', message: 'Need price list' }).expect(201)).body;
    const two = (await owner.post('/v1/leads').send({ source: 'alibaba', name: 'Rule Two', email: 'two@rules.example', message: 'Best price?' }).expect(201)).body;
    const skip = (await owner.post('/v1/leads').send({ source: 'website', name: 'Rule Skip', email: 'skip@rules.example', message: 'price' }).expect(201)).body;
    expect(one.rules).toEqual(['Hot portal leads']);
    expect(skip.rules).toEqual([]);
    const rows = (await owner.get('/v1/leads').query({ q: 'Rule ' }).expect(200)).body.rows as { id: string; tags: string[]; status: string; ownerName: string | null; notes: { by: string }[] }[];
    const r1 = rows.find((r) => r.id === one.id)!, r2 = rows.find((r) => r.id === two.id)!;
    expect(r1).toMatchObject({ status: 'contacted', tags: ['hot'] });
    expect(r1.notes.at(-1)!.by).toBe('Automation: Hot portal leads');
    if (ids.length > 1) expect(r1.ownerName).not.toBe(r2.ownerName);
    const tasks = (await owner.get('/v1/tasks').query({ subjectType: 'sales.lead', subjectId: one.id }).expect(200)).body;
    expect(tasks[0].title).toBe('Call back: Rule One');
    const list = (await owner.get('/v1/leads/rules').expect(200)).body;
    expect(list.find((r: { id: string }) => r.id === rule.id).runs).toBe(2);
    await owner.patch(`/v1/leads/rules/${rule.id}`).send({ version: 1, active: false }).expect(200);
    expect((await owner.post('/v1/leads').send({ source: 'indiamart', name: 'Rule Off', email: 'off@rules.example', message: 'price' }).expect(201)).body.rules).toEqual([]);
    await (await login(B_OWNER)).post(`/v1/leads/rules/${rule.id}/delete`).expect(404);
    await owner.post(`/v1/leads/rules/${rule.id}/delete`).expect(201);
    void me;
  });
});
