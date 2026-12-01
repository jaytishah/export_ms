import { afterAll, describe, expect, it } from 'vitest';
import { closeDb } from '../src/db/client';
import { A_OWNER, A_SALES, B_OWNER, getApp, login } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

describe('appointments and targets (1.2.6)', () => {
  it('books meetings in the buyer time zone, closes them with an outcome, and tracks monthly targets', async () => {
    const owner = await login(A_OWNER);
    const at = new Date(Date.now() + 2 * 86_400_000);
    at.setUTCHours(6, 0, 0, 0);
    await owner.post('/v1/appointments').send({ title: 'Price call', startsAt: at.toISOString(), withName: 'Omar', timeZone: 'Mars/Olympus' }).expect(400);
    const { body } = await owner.post('/v1/appointments').send({
      title: 'Price call', startsAt: at.toISOString(), minutes: 45, timeZone: 'Asia/Dubai', kind: 'video', meetingLink: 'https://meet.example/abc', withName: 'Omar Haddad',
    }).expect(201);
    const list = (await owner.get('/v1/appointments').expect(200)).body;
    expect(list.find((a: { id: string }) => a.id === body.id)).toMatchObject({ timeZone: 'Asia/Dubai', minutes: 45, status: 'scheduled' });
    await owner.patch(`/v1/appointments/${body.id}`).send({ status: 'done', outcome: 'Agreed 2 × 40HC trial order' }).expect(200);
    await (await login(B_OWNER)).patch(`/v1/appointments/${body.id}`).send({ status: 'cancelled' }).expect(404);

    const people = (await owner.get('/v1/people').expect(200)).body as { userId: string }[];
    const month = new Date().toISOString().slice(0, 7);
    await owner.post('/v1/targets').send({ userId: people[0]!.userId, month, currency: 'USD', orderValue: '50000', qualifiedLeads: 10 }).expect(201);
    await owner.post('/v1/targets').send({ userId: people[0]!.userId, month, currency: 'USD', orderValue: '60000', qualifiedLeads: 12 }).expect(201);
    const targets = (await owner.get('/v1/targets').query({ month }).expect(200)).body;
    expect(targets.filter((t: { userId: string }) => t.userId === people[0]!.userId)).toEqual([expect.objectContaining({ orderValue: '60000.00', qualifiedLeads: 12 })]);
    await (await login(A_SALES)).post('/v1/targets').send({ userId: people[0]!.userId, month, orderValue: '1' }).expect(403);
  });
});
