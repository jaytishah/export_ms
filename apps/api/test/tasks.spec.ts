import { afterAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { Person, Task } from '@jahaaz/shared';
import { closeDb, sysDb } from '../src/db/client';
import { clock, notification } from '../src/db/schema';
import { A_OWNER, A_SALES, B_OWNER, getApp, login } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

type Agent = Awaited<ReturnType<typeof login>>;
const first = async (agent: Agent, kind: string, q: string) => (await agent.get(`/v1/masters/${kind}`).query({ q }).expect(200)).body.rows[0].id as string;

describe('record tasks', () => {
  it('assigns a dated task to a colleague, notifies them, runs a clock and closes it when done', async () => {
    const owner = await login(A_OWNER);
    const sales = await login(A_SALES);
    const countryId = await first(sales, 'country', 'United Arab Emirates');
    const productId = await first(owner, 'product', 'TILE-PGVT-6060');
    // A buyer the sales executive owns, so they can see the enquiry their task belongs to.
    const buyer = await sales.post('/v1/masters/buyer').send({ legal_name: 'Task test buyer', country_id: countryId }).expect(201);
    const { body: { id } } = await sales.post('/v1/sales/enquiries').send({ title: 'Enquiry with follow-ups', buyerId: buyer.body.id, lines: [{ productId, quantity: '5' }] }).expect(201);

    const people: Person[] = (await owner.get('/v1/people').expect(200)).body;
    const salesPerson = people.find((p) => p.name.toLowerCase().includes('sales'))!;
    expect(salesPerson).toBeDefined();
    expect(Object.keys(salesPerson)).toEqual(['userId', 'name']);

    const due = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const subject = { subjectType: 'sales.opportunity', subjectId: id };
    await owner.post('/v1/tasks').send({ ...subject, title: 'x' }).expect(400);
    const { body: created } = await owner.post('/v1/tasks').send({ ...subject, title: 'Send revised price list', assigneeId: salesPerson.userId, dueDate: due }).expect(201);

    const listed: Task[] = (await owner.get('/v1/tasks').query(subject).expect(200)).body;
    expect(listed).toMatchObject([{ id: created.id, title: 'Send revised price list', assigneeName: salesPerson.name, dueDate: due, doneAt: null, subjectTitle: 'Enquiry with follow-ups' }]);
    const mine: Task[] = (await sales.get('/v1/tasks/mine').expect(200)).body;
    expect(mine.map((t) => t.id)).toContain(created.id);
    const [note] = await sysDb().select().from(notification).where(and(eq(notification.user_id, salesPerson.userId), eq(notification.kind, 'task.assigned')));
    expect(note).toMatchObject({ title: 'Task: Send revised price list', link: `/sales/enquiries/${id}` });
    const timer = async () => (await sysDb().select().from(clock).where(and(eq(clock.subject_type, 'core.task'), eq(clock.subject_id, created.id))))[0];
    expect((await timer())?.status).toBe('running');

    await sales.patch(`/v1/tasks/${created.id}`).send({ version: 1, done: true }).expect(200);
    await sales.patch(`/v1/tasks/${created.id}`).send({ version: 1, done: false }).expect(409);
    expect((await timer())?.status).toBe('met');
    expect((await sales.get('/v1/tasks/mine').expect(200)).body.map((t: Task) => t.id)).not.toContain(created.id);

    const other = await login(B_OWNER);
    await other.get('/v1/tasks').query(subject).expect(404);
    await other.patch(`/v1/tasks/${created.id}`).send({ version: 2, done: false }).expect(404);
    expect((await other.get('/v1/people').expect(200)).body.map((p: Person) => p.userId)).not.toContain(salesPerson.userId);
  });
});
