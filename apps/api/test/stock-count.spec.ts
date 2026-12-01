import { afterAll, describe, expect, it } from 'vitest';
import type { StockCountView } from '@jahaaz/shared';
import { closeDb } from '../src/db/client';
import { A_OWNER, A_SALES, B_OWNER, first, getApp, login } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

describe('stock counts', () => {
  it('freezes book quantities, needs approval beyond tolerance, and posts differences as adjustments', async () => {
    const owner = await login(A_OWNER);
    const [morbi, hs, kg] = await Promise.all([first(owner, 'location', 'Morbi'), first(owner, 'hs_code', '69072100'), first(owner, 'uom', 'KGS')]);
    const item = (await owner.post('/v1/masters/product').send({ sku: 'CNT-SAND', name: 'Silica sand', hs_code_id: hs, base_uom_id: kg }).expect(201)).body.id as string;
    const unstocked = (await owner.post('/v1/masters/product').send({ sku: 'CNT-ZIRCON', name: 'Zircon opacifier', hs_code_id: hs, base_uom_id: kg }).expect(201)).body.id as string;
    for (const [batch, quantity] of [['C1', '1000'], ['C2', '500']]) {
      await owner.post('/v1/inventory/adjustments').send({ productId: item, locationId: morbi, batch, quantity, reason: 'Opening stock' }).expect(201);
    }

    const { body: opened } = await owner.post('/v1/inventory/counts').send({ locationId: morbi, productIds: [item, unstocked], note: 'Monthly raw-material count' }).expect(201);
    expect(opened.lines).toBe(3);
    await owner.post('/v1/inventory/counts').send({ locationId: morbi, productIds: [item] }).expect(409);
    const path = `/v1/inventory/counts/${opened.id}`;
    const read = async (): Promise<StockCountView> => (await owner.get(path).expect(200)).body;
    const sheet = await read();
    expect(sheet.lines.map((l) => [l.sku, l.batch, l.bookQty])).toEqual([['CNT-SAND', 'C1', '1000'], ['CNT-SAND', 'C2', '500'], ['CNT-ZIRCON', null, '0']]);
    const [c1, c2, zircon] = sheet.lines;

    // C1 within 0.5% tolerance; C2 is 2% short; zircon found where the book says none.
    await owner.post(`${path}/lines`).send({ version: 1, lines: [{ lineId: c1!.id, countedQty: '997' }, { lineId: c2!.id, countedQty: '490' }, { lineId: zircon!.id, countedQty: '12' }] }).expect(201);
    const counted = await read();
    expect(counted.lines.map((l) => [l.variance, l.needsApproval])).toEqual([['-3', false], ['-10', true], ['12', true]]);
    expect(counted.summary).toEqual({ lines: 3, counted: 3, withVariance: 3, needApproval: 2 });

    await owner.post(`${path}/post`).send({ version: 2 }).expect(400);
    expect((await owner.post(`${path}/post`).send({ version: 2, approvalNote: 'Approved by plant head; C2 bag torn in yard' }).expect(201)).body).toMatchObject({ status: 'posted', adjustments: 3 });
    const stock = (await owner.get('/v1/inventory/stock').query({ q: 'CNT-' }).expect(200)).body as { sku?: string; batch: string | null; quantity: string }[];
    expect(stock).toEqual(expect.arrayContaining([
      expect.objectContaining({ batch: 'C1', quantity: '997' }), expect.objectContaining({ batch: 'C2', quantity: '490' }), expect.objectContaining({ batch: null, quantity: '12' }),
    ]));
    await owner.post(`${path}/lines`).send({ version: 3, lines: [{ lineId: c1!.id, countedQty: '1' }] }).expect(409);

    const sales = await login(A_SALES);
    await sales.post('/v1/inventory/counts').send({ locationId: morbi }).expect(403);
    const other = await login(B_OWNER);
    await other.get(path).expect(404);
  });
});
