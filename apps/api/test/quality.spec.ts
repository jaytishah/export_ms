import { afterAll, describe, expect, it } from 'vitest';
import type { QcHoldRow } from '@jahaaz/shared';
import { closeDb } from '../src/db/client';
import { A_OWNER, A_SALES, B_OWNER, first, getApp, login } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

describe('quality inspections and holds', () => {
  it('holds a failed lot out of every stock move until released, and writes it off on reject', async () => {
    const owner = await login(A_OWNER);
    const [morbi, tile] = await Promise.all([first(owner, 'location', 'Morbi'), first(owner, 'product', 'TILE-PGVT-6060')]);
    const adjust = (quantity: string, batch: string) => owner.post('/v1/inventory/adjustments').send({ productId: tile, locationId: morbi, quantity, batch, reason: 'QC test' });
    await adjust('100', 'Q1').expect(201);
    await adjust('50', 'Q2').expect(201);

    const lot = { stage: 'in_process', productId: tile, locationId: morbi, batch: 'Q1', lotSize: 100, sampleSize: 20, acceptNo: 3 };
    await owner.post('/v1/quality/inspections').send({ ...lot, sampleSize: 101 }).expect(400);
    const pass = (await owner.post('/v1/quality/inspections').send({ ...lot, major: 3 }).expect(201)).body;
    expect(pass).toMatchObject({ result: 'pass', holdId: null });
    const fail = (await owner.post('/v1/quality/inspections').send({ ...lot, major: 1, critical: 1 }).expect(201)).body;
    expect(fail).toMatchObject({ result: 'fail', reasons: [expect.stringMatching(/critical/)], holdId: expect.any(String) });

    // BR-15: the held batch cannot leave; the other batch still can.
    await adjust('-1', 'Q1').expect(400);
    await adjust('-1', 'Q2').expect(201);
    await owner.post('/v1/quality/holds').send({ productId: tile, locationId: morbi, batch: 'Q1', reason: 'Again' }).expect(409);

    const holds: QcHoldRow[] = (await owner.get('/v1/quality/holds').query({ status: 'active' }).expect(200)).body;
    const held = holds.find((h) => h.id === fail.holdId)!;
    expect(held).toMatchObject({ batch: 'Q1', heldQty: '100', status: 'active' });
    expect((await owner.get('/v1/quality/inspections').expect(200)).body[0]).toMatchObject({ result: 'fail', holdId: fail.holdId });

    // Release needs a basis; afterwards the batch moves again.
    await owner.post(`/v1/quality/holds/${held.id}/decision`).send({ version: held.version, decision: 'release', note: '' }).expect(400);
    await owner.post(`/v1/quality/holds/${held.id}/decision`).send({ version: held.version, decision: 'release', note: 'Re-test TR-118 passed' }).expect(201);
    await owner.post(`/v1/quality/holds/${held.id}/decision`).send({ version: held.version + 1, decision: 'reject', note: 'Changed mind' }).expect(409);
    await adjust('-1', 'Q1').expect(201);

    // A manual hold on Q2, rejected: the balance is written off.
    const { id: manual } = (await owner.post('/v1/quality/holds').send({ productId: tile, locationId: morbi, batch: 'Q2', reason: 'Shade variation reported' }).expect(201)).body;
    expect((await owner.post(`/v1/quality/holds/${manual}/decision`).send({ version: 1, decision: 'reject', note: 'Scrapped, CAPA-7' }).expect(201)).body)
      .toMatchObject({ status: 'rejected', lotsWrittenOff: 1 });
    const after: QcHoldRow[] = (await owner.get('/v1/quality/holds').expect(200)).body;
    expect(after.find((h) => h.id === manual)).toMatchObject({ status: 'rejected', heldQty: '0' });

    const sales = await login(A_SALES);
    await sales.get('/v1/quality/holds').expect(403);
    const other = await login(B_OWNER);
    expect((await other.get('/v1/quality/holds').expect(200)).body).toEqual([]);
  });
});
