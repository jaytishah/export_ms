import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { closeDb, sysDb } from '../src/db/client';
import { backgroundJob, clock, deadLetter, notification, outboxEvent, processedEvent } from '../src/db/schema';
import { db, runInTenant, systemCtx } from '../src/core/context';
import { evaluateClock } from '../src/core/clocks';
import { nextNumber } from '../src/core/numbering';
import { uuidv7 } from '../src/core/util';
import { CONSUMERS, relayOutbox, runConsumer, runQueuedEvent, sweepClocks, type EventJob } from '../src/jobs/consumers';
import { enqueue, processNextJob } from '../src/jobs/queues';
import { ImportService } from '../src/modules/imports';
import { MastersService } from '../src/modules/masters';
import { A_OWNER, getApp, login, tenantIdOf, userIdOf } from './helpers';

let A: string;
let owner: string;
beforeAll(async () => {
  A = await tenantIdOf('Demo Ceramica');
  owner = await userIdOf(A_OWNER);
});
afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

const asOwner = <T>(fn: () => Promise<T>) => runInTenant({ ...systemCtx(A, 'test'), actorType: 'user', userId: owner }, fn);

describe('clock engine', () => {
  const due = new Date('2027-03-31T18:29:59Z');
  const day = 86400_000;
  it('evaluates running → warning → critical → breached at the configured thresholds', () => {
    expect(evaluateClock(due, [60, 30, 7], new Date(due.getTime() - 90 * day)).status).toBe('running');
    expect(evaluateClock(due, [60, 30, 7], new Date(due.getTime() - 45 * day)).status).toBe('warning');
    expect(evaluateClock(due, [60, 30, 7], new Date(due.getTime() - 3 * day)).status).toBe('critical');
    expect(evaluateClock(due, [60, 30, 7], new Date(due.getTime() + 1)).status).toBe('breached');
  });
  it('schedules the next check at the next threshold, not every minute', () => {
    const now = new Date(due.getTime() - 90 * day);
    expect(evaluateClock(due, [60, 30, 7], now).nextCheckAt.getTime()).toBe(due.getTime() - 60 * day);
  });

  it('the seeded RCMC (expiring in ~40 days) already shows a warning', async () => {
    expect(await relayOutbox()).toBeGreaterThan(0);
    while (await processNextJob('events', runQueuedEvent)) { /* drain seeded events */ }
    const all = await sysDb().select().from(clock).where(eq(clock.tenant_id, A));
    expect(all.some((c) => c.title.includes('RCMC') && c.status === 'warning')).toBe(true);
  });

  it('a licence with an expiry date gets a clock via the outbox consumer, and the sweeper escalates it', async () => {
    const masters = new MastersService();
    const valid_to = new Date(Date.now() + 100 * 86400_000).toISOString().slice(0, 10);
    const { id } = await asOwner(async () => {
      const entity = (await masters.list('legal_entity', {})).rows[0]!;
      return masters.create('exporter_licence', { legal_entity_id: entity.id, kind: 'FSSAI', number: 'FSSAI-TEST-1', valid_to });
    });
    const [ev] = await sysDb().select().from(outboxEvent).where(and(eq(outboxEvent.aggregate_id, id), eq(outboxEvent.type, 'mdm.exporter_licence.created')));
    expect(ev).toBeDefined();
    const job: EventJob = { id: ev!.id, tenantId: A, type: ev!.type, aggregateType: ev!.aggregate_type, aggregateId: id, payload: ev!.payload as Record<string, unknown> };
    expect(CONSUMERS['expiry-clocks']!.match(job.type)).toBe(true);
    expect(await relayOutbox()).toBeGreaterThan(0);
    while (await processNextJob('events', runQueuedEvent)) { /* drain queued events */ }
    await runConsumer('expiry-clocks', job); // duplicate delivery is a no-op (BR-28)
    const processed = await sysDb().select().from(processedEvent).where(eq(processedEvent.event_id, ev!.id));
    expect(processed).toHaveLength(1);
    const clocks = await sysDb().select().from(clock).where(eq(clock.subject_id, id));
    expect(clocks).toHaveLength(1);
    expect(clocks[0]).toMatchObject({ status: 'running', owner_id: owner, kind: 'expiry' });

    // Jump 80 days ahead: the 60-day threshold has passed → warning + notification to the owner.
    await sweepClocks(new Date(Date.now() + 80 * 86400_000));
    const [after] = await sysDb().select().from(clock).where(eq(clock.subject_id, id));
    expect(after!.status).toBe('warning');
    const notes = await sysDb().select().from(notification).where(and(eq(notification.user_id, owner), eq(notification.kind, 'clock.warning')));
    expect(notes.some((n) => n.title.includes('FSSAI-TEST-1'))).toBe(true);
  });

});

describe('PostgreSQL background jobs', () => {
  it('commits enqueues with the request, de-duplicates and lets one worker claim each job', async () => {
    const key = uuidv7();
    const add = () => enqueue(db(), 'jobs', 'test.claim', { tenantId: A }, key);
    await expect(asOwner(async () => { await add(); throw new Error('abort'); })).rejects.toThrow('abort');
    expect(await processNextJob('jobs', async () => {})).toBe(false);
    await asOwner(async () => { await add(); await add(); });

    let calls = 0;
    const handle = async () => { calls++; };
    const claimed = await Promise.all([processNextJob('jobs', handle), processNextJob('jobs', handle)]);
    expect(claimed.sort()).toEqual([false, true]);
    expect(calls).toBe(1);
  });

  it('backs off, moves the fifth failure to the dead-letter list, and supports replay', async () => {
    const name = `test.fail.${uuidv7()}`;
    await asOwner(() => enqueue(db(), 'jobs', name, { tenantId: A }, name));
    const fail = async () => { throw new Error('test failure'); };
    for (let attempts = 1; attempts < 5; attempts++) {
      expect(await processNextJob('jobs', fail)).toBe(true);
      const [job] = await sysDb().select().from(backgroundJob).where(eq(backgroundJob.job_name, name));
      expect(job).toMatchObject({ attempts });
      expect(job!.available_at.getTime()).toBeGreaterThan(Date.now());
      expect(await processNextJob('jobs', fail)).toBe(false);
      await sysDb().update(backgroundJob).set({ available_at: new Date(0) }).where(eq(backgroundJob.id, job!.id));
    }
    expect(await processNextJob('jobs', fail)).toBe(true);
    const [failed] = await sysDb().select().from(deadLetter).where(eq(deadLetter.job_name, name));
    expect(failed).toMatchObject({ attempts: 5, error: 'test failure' });
    const a = await login(A_OWNER);
    await a.post(`/v1/admin/dead-letters/${failed!.id}/replay`).expect(201);
    const replayed = await sysDb().select().from(backgroundJob).where(eq(backgroundJob.job_name, name));
    expect(replayed).toMatchObject([{ tenant_id: A, attempts: 0 }]);
    expect(await processNextJob('jobs', async () => {})).toBe(true);
    expect(await processNextJob('jobs', fail)).toBe(false);
  });
});

describe('numbering (BR-01)', () => {
  it('20 concurrent issuers get 20 distinct, gap-free numbers', async () => {
    const entityId = await asOwner(async () => (await new MastersService().list('legal_entity', {})).rows[0]!.id);
    const { rows: [series] } = await asOwner(() => new MastersService().list('number_series', {
      'f.legal_entity_id': entityId, 'f.doc_type': 'commercial_invoice', 'f.fy': '2026-27',
    }));
    const first = series!.next_value as number;
    const nums = await Promise.all(Array.from({ length: 20 }, () => asOwner(() => nextNumber(entityId, 'commercial_invoice', '2026-27'))));
    expect(new Set(nums).size).toBe(20);
    expect(nums.slice().sort()).toEqual(Array.from({ length: 20 }, (_, i) => `EXP/GJ/26-27/${String(first + i).padStart(3, '0')}`));
  });
  it('a rolled-back transaction does not burn a number', async () => {
    const entityId = await asOwner(async () => (await new MastersService().list('legal_entity', {})).rows[0]!.id);
    let rolledBack: string | undefined;
    await expect(asOwner(async () => {
      rolledBack = await nextNumber(entityId, 'quotation', '2026-27');
      throw new Error('abort');
    })).rejects.toThrow('abort');
    expect(await asOwner(() => nextNumber(entityId, 'quotation', '2026-27'))).toBe(rolledBack);
  });
});

describe('CSV import with preview, commit and rollback', () => {
  it('maps headers, classifies rows, commits and rolls back only untouched rows', async () => {
    const a = await login(A_OWNER);
    const csv = [
      'Legal name,Country,City,Credit limit (buyer currency),Risk rating',
      'Import Buyer One,AE,Sharjah,1000.00,Low',
      'Import Buyer Two,United Kingdom,London,abc,Medium',
      'Import Buyer Three,ZZ,Nowhere,,Low',
      'Gulf Demo Building Materials LLC,AE,Dubai,75000.00,Low',
    ].join('\n');
    const created = await a.post('/v1/imports').field('entityType', 'buyer').attach('file', Buffer.from(csv), 'buyers.csv').expect(201);
    const job = created.body;
    expect(job.mapping).toEqual({
      'Legal name': 'legal_name', Country: 'country_id', City: 'city', 'Credit limit (buyer currency)': 'credit_limit', 'Risk rating': 'risk_rating',
    });
    const prev = await a.post(`/v1/imports/${job.id}/preview`).send({ mapping: job.mapping }).expect(201);
    expect(prev.body.counts).toMatchObject({ rows: 4, create: 1, update: 1, reject: 2 });
    const rejects = (await a.get(`/v1/imports/${job.id}/rows?action=reject`).expect(200)).body;
    expect(rejects.map((r: { errors: Record<string, string> }) => Object.keys(r.errors)[0])).toEqual(['credit_limit', 'country_id']);

    const imports = new ImportService(new MastersService());
    const submitted = await Promise.all([a.post(`/v1/imports/${job.id}/commit`), a.post(`/v1/imports/${job.id}/commit`)]);
    expect(submitted.map((r) => r.status).sort()).toEqual([201, 400]);
    const { jobRunId } = submitted.find((r) => r.status === 201)!.body;
    expect(await processNextJob('jobs', (j) => imports.runQueued(j))).toBe(true);
    expect(await processNextJob('jobs', (j) => imports.runQueued(j))).toBe(false);
    const runs = (await a.get('/v1/admin/jobs').expect(200)).body;
    expect(runs).toEqual(expect.arrayContaining([expect.objectContaining({ id: jobRunId, status: 'done', progress: 4 })]));
    const one = (await a.get('/v1/masters/buyer?q=Import%20Buyer%20One').expect(200)).body.rows[0];
    expect(one).toMatchObject({ city: 'Sharjah', credit_limit: '1000.00' });
    const gulf = (await a.get('/v1/masters/buyer?q=Gulf%20Demo').expect(200)).body.rows[0];
    expect(gulf.credit_limit).toBe('75000.00');

    // Someone edits the imported buyer afterwards → rollback must keep it.
    await a.patch(`/v1/masters/buyer/${one.id}`).send({ city: 'Ajman', version: one.version }).expect(200);
    await a.post(`/v1/imports/${job.id}/rollback`).expect(201);
    expect(await processNextJob('jobs', (j) => imports.runQueued(j))).toBe(true);
    const rolledBack = (await a.get(`/v1/imports/${job.id}`).expect(200)).body;
    expect(rolledBack.counts.rollback).toEqual({ reverted: 1, kept_changed: 1, kept_in_use: 0 });
    expect((await a.get('/v1/masters/buyer?q=Gulf%20Demo').expect(200)).body.rows[0].credit_limit).toBe('50000.00');
    expect((await a.get('/v1/masters/buyer?q=Import%20Buyer%20One').expect(200)).body.rows[0].city).toBe('Ajman');
  });

  it('rejects files that are not what they claim to be', async () => {
    const a = await login(A_OWNER);
    await a.post('/v1/imports').field('entityType', 'buyer').attach('file', Buffer.from([0x4d, 0x5a, 0x00, 0x01]), 'evil.csv').expect(400);
    await a.post('/v1/files').attach('file', Buffer.from('MZ\x00binary'), 'invoice.pdf').expect(400);
  });
});
