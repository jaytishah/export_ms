import { afterAll, describe, expect, it } from 'vitest';
import type { JobWorkView } from '@jahaaz/shared';
import { closeDb } from '../src/db/client';
import { A_OWNER, A_SALES, B_OWNER, first, getApp, login } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

describe('job work', () => {
  it('sends material on challans, takes returns, reconciles and closes', async () => {
    const owner = await login(A_OWNER);
    const [entityId, morbi, tile, hs, kg] = await Promise.all([
      first(owner, 'legal_entity'), first(owner, 'location', 'Morbi'), first(owner, 'product', 'TILE-PGVT-6060'), first(owner, 'hs_code', '69072100'), first(owner, 'uom', 'KGS'),
    ]);
    const blank = (await owner.post('/v1/masters/product').send({ sku: 'JW-BLANK', name: 'Unpolished blank', hs_code_id: hs, base_uom_id: kg }).expect(201)).body.id as string;
    const polisher = (await owner.post('/v1/masters/party').send({ kind: 'job_worker', legal_name: 'Shree Polishers' }).expect(201)).body.id as string;
    const supplier = (await owner.post('/v1/masters/party').send({ kind: 'supplier', legal_name: 'Not A Job Worker' }).expect(201)).body.id as string;

    const order = { entityId, partyId: polisher, process: 'Polishing', inputProductId: blank, outputProductId: tile, locationId: morbi, yieldPct: '95', allowedWastagePct: '2', ratePerUnit: '12.5' };
    await owner.post('/v1/production/job-work').send({ ...order, partyId: supplier }).expect(400);
    const { body: created } = await owner.post('/v1/production/job-work').send(order).expect(201);
    expect(created.number).toMatch(/^JW\/GJ\/26-27\/\d{3}$/);
    const path = `/v1/production/job-work/${created.id}`;
    const read = async (): Promise<JobWorkView> => (await owner.get(path).expect(200)).body;

    // Cannot send what is not in stock; then send on two challans.
    await owner.post(`${path}/send`).send({ version: 1, quantity: '1000', sentOn: '2026-11-20' }).expect(400);
    await owner.post('/v1/inventory/adjustments').send({ productId: blank, locationId: morbi, quantity: '1000', batch: 'B1', reason: 'Opening stock' }).expect(201);
    expect((await owner.post(`${path}/send`).send({ version: 1, quantity: '600', batch: 'B1', sentOn: '2026-11-20' }).expect(201)).body.challan).toBe(`${created.number}/1`);
    await owner.post(`${path}/send`).send({ version: 2, quantity: '400', batch: 'B1', sentOn: '2026-11-25' }).expect(201);
    const sent = await read();
    expect(sent.movements[0]).toMatchObject({ kind: 'sent', dueOn: '2027-11-20', challan: `${created.number}/1` });
    expect(sent.reconciliation.withJobWorker).toBe('1000');

    // Returns: processed at 95% yield, unprocessed, wastage; over-return refused; party is paid on processed output.
    await owner.post(`${path}/receive`).send({ version: 3, processedQty: '1000', receivedOn: '2026-11-28' }).expect(400);
    await owner.post(`${path}/receive`).send({ version: 3, processedQty: '855', unprocessedQty: '20', wastageQty: '30', batch: 'P1', receivedOn: '2026-11-28', partyChallan: 'SP-77' }).expect(201);
    const back = await read();
    expect(back.reconciliation).toEqual({ inputConsumed: '900', withJobWorker: '50', excessWastage: '10', overReturned: false });
    expect(back.amountPayable).toBe('10687.50');
    const stock = (await owner.get('/v1/inventory/stock').query({ q: 'TILE-PGVT-6060' }).expect(200)).body;
    expect(stock).toEqual(expect.arrayContaining([expect.objectContaining({ batch: 'P1', quantity: '855' })]));

    // Cannot close while material is still out.
    await owner.post(`${path}/close`).send({ version: 4 }).expect(409);
    await owner.post(`${path}/receive`).send({ version: 4, wastageQty: '50', receivedOn: '2026-11-30' }).expect(201);
    await owner.post(`${path}/close`).send({ version: 5 }).expect(201);
    expect((await read()).status).toBe('closed');
    await owner.post(`${path}/send`).send({ version: 6, quantity: '1', sentOn: '2026-11-30' }).expect(409);

    const sales = await login(A_SALES);
    await sales.get('/v1/production/job-work').expect(403);
    const other = await login(B_OWNER);
    await other.get(path).expect(404);
  });
});
