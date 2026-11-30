import { afterAll, describe, expect, it } from 'vitest';
import type { Sample } from '@jahaaz/shared';
import { closeDb } from '../src/db/client';
import { A_OWNER, A_SALES, B_OWNER, getApp, login } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

type Agent = Awaited<ReturnType<typeof login>>;
const first = async (agent: Agent, kind: string, q: string) => (await agent.get(`/v1/masters/${kind}`).query({ q }).expect(200)).body.rows[0].id as string;

describe('product samples', () => {
  it('runs a sample from request to buyer feedback in order, with courier details, audit and isolation', async () => {
    const owner = await login(A_OWNER);
    const [buyerId, productId] = await Promise.all([first(owner, 'buyer', 'Gulf Demo'), first(owner, 'product', 'TILE-PGVT-6060')]);
    const { body: { id } } = await owner.post('/v1/sales/enquiries').send({ title: 'Sample before order', buyerId, lines: [{ productId, quantity: '10' }] }).expect(201);
    const path = `/v1/sales/enquiries/${id}/samples`;

    await owner.post(path).send({ productId, quantity: '0', purpose: 'Shade check' }).expect(400);
    const { body: created } = await owner.post(path).send({ productId, quantity: '2', purpose: 'Shade and finish check', costInr: '1800' }).expect(201);
    const read = async (): Promise<Sample> => (await owner.get(path).expect(200)).body.find((s: Sample) => s.id === created.id);
    expect(await read()).toMatchObject({ status: 'requested', quantity: '2.000', unit: 'BOX', costInr: '1800.00', sku: 'TILE-PGVT-6060' });

    const step = `${path}/${created.id}`;
    await owner.patch(step).send({ to: 'dispatched', version: 1, courier: 'DHL', awb: '1234567890' }).expect(409);
    await owner.patch(step).send({ to: 'in_production', version: 1 }).expect(200);
    await owner.patch(step).send({ to: 'dispatched', version: 2, courier: 'DHL' }).expect(400);
    await owner.patch(step).send({ to: 'dispatched', version: 1, courier: 'DHL', awb: '1234567890' }).expect(409);
    await owner.patch(step).send({ to: 'dispatched', version: 2, courier: 'DHL', awb: '1234567890' }).expect(200);
    await owner.patch(step).send({ to: 'delivered', version: 3 }).expect(200);
    await owner.patch(step).send({ to: 'feedback', version: 4, feedback: 'Shade matches; approve bulk order', approved: true }).expect(200);
    const done = await read();
    expect(done).toMatchObject({ status: 'feedback', courier: 'DHL', awb: '1234567890', approved: true, feedback: 'Shade matches; approve bulk order' });
    expect(done.dispatchedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const audit = (await owner.get('/v1/audit/record').query({ entity: 'sales.sample', id: created.id }).expect(200)).body;
    expect(audit.filter((row: { action: string }) => row.action === 'update')).toHaveLength(4);

    for (const other of [await login(A_SALES), await login(B_OWNER)]) {
      await other.get(path).expect(404);
      await other.patch(step).send({ to: 'delivered', version: 5 }).expect(404);
    }
  });
});
