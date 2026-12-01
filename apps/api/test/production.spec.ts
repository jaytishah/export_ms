import { afterAll, describe, expect, it } from 'vitest';
import type { BomView, WorkOrderView } from '@jahaaz/shared';
import { closeDb } from '../src/db/client';
import { A_OWNER, A_SALES, B_OWNER, first, getApp, login, type Agent } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

async function material(owner: Agent, sku: string, name: string) {
  const [hs, kg] = await Promise.all([first(owner, 'hs_code', '69072100'), first(owner, 'uom', 'KGS')]);
  return (await owner.post('/v1/masters/product').send({ sku, name, hs_code_id: hs, base_uom_id: kg }).expect(201)).body.id as string;
}

describe('bills of materials and work orders', () => {
  it('versions a BOM, refuses cycles, runs a work order from issue to output, and keeps it isolated', async () => {
    const owner = await login(A_OWNER);
    const [entityId, morbi, tile] = await Promise.all([first(owner, 'legal_entity'), first(owner, 'location', 'Morbi'), first(owner, 'product', 'TILE-PGVT-6060')]);
    const clay = await material(owner, 'RM-CLAY', 'Ball clay');
    const glaze = await material(owner, 'RM-GLAZE', 'Glaze frit');
    const glazeAlt = await material(owner, 'RM-GLAZE-ALT', 'Glaze frit (alternate supplier)');

    // A work order needs an active BOM.
    const wo = { entityId, productId: tile, locationId: morbi, plannedQty: '100', dueOn: '2027-01-15' };
    await owner.post('/v1/production/work-orders').send(wo).expect(400);

    await owner.post('/v1/production/boms').send({ productId: tile, outputQty: '10', lines: [{ componentId: tile, quantity: '1' }] }).expect(400);
    const { body: v1 } = await owner.post('/v1/production/boms').send({
      productId: tile, outputQty: '10', scrapPct: '2', lines: [
        { componentId: clay, quantity: '135', scrapPct: '5' }, { componentId: glaze, quantity: '1.5', substituteId: glazeAlt },
      ],
    }).expect(201);
    expect(v1.version).toBe(1);
    await owner.post(`/v1/production/boms/${v1.id}/activate`).expect(201);
    await owner.post(`/v1/production/boms/${v1.id}/activate`).expect(409);
    const view: BomView = (await owner.get(`/v1/production/boms/${v1.id}`).expect(200)).body;
    expect(view).toMatchObject({ status: 'active', version: 1, outputQty: '10', lines: [{ sku: 'RM-CLAY', quantity: '135' }, { sku: 'RM-GLAZE', substituteSku: 'RM-GLAZE-ALT' }] });
    expect((await owner.get(`/v1/production/boms/${v1.id}/explode`).query({ qty: '100' }).expect(200)).body.bought)
      .toEqual(expect.arrayContaining([expect.objectContaining({ productId: clay, quantity: '1445.85', sku: 'RM-CLAY' }), expect.objectContaining({ productId: glaze, quantity: '15.3' })]));

    // Clay made from the tile would be a cycle.
    const { body: loop } = await owner.post('/v1/production/boms').send({ productId: clay, outputQty: '1', lines: [{ componentId: tile, quantity: '1' }] }).expect(201);
    await owner.post(`/v1/production/boms/${loop.id}/activate`).expect(409);

    // Version 2 supersedes version 1 on activation.
    const { body: v2 } = await owner.post('/v1/production/boms').send({ productId: tile, outputQty: '10', lines: [{ componentId: clay, quantity: '130' }, { componentId: glaze, quantity: '1.5', substituteId: glazeAlt }] }).expect(201);
    expect(v2.version).toBe(2);
    await owner.post(`/v1/production/boms/${v2.id}/activate`).expect(201);
    expect((await owner.get(`/v1/production/boms/${v1.id}`).expect(200)).body.status).toBe('superseded');

    const { body: created } = await owner.post('/v1/production/work-orders').send(wo).expect(201);
    expect(created.number).toMatch(/^WO\/GJ\/26-27\/\d{3}$/);
    const read = async (): Promise<WorkOrderView> => (await owner.get(`/v1/production/work-orders/${created.id}`).expect(200)).body;
    expect(await read()).toMatchObject({ status: 'draft', bomVersion: 2, materials: [{ sku: 'RM-CLAY', requiredQty: '1300', issuedQty: '0', shortQty: '1300' }, { requiredQty: '15' }] });

    // Material cannot be issued to a draft, nor more than is in stock, nor something outside the BOM.
    await owner.post(`/v1/production/work-orders/${created.id}/issues`).send({ version: 1, lines: [{ productId: clay, quantity: '1' }] }).expect(409);
    await owner.post(`/v1/production/work-orders/${created.id}/status`).send({ action: 'release', version: 1 }).expect(201);
    await owner.post(`/v1/production/work-orders/${created.id}/issues`).send({ version: 2, lines: [{ productId: clay, quantity: '1300' }] }).expect(400);
    for (const [productId, quantity] of [[clay, '2000'], [glazeAlt, '20']] as const) {
      await owner.post('/v1/inventory/adjustments').send({ productId, locationId: morbi, quantity, batch: 'L1', reason: 'Opening stock' }).expect(201);
    }
    await owner.post(`/v1/production/work-orders/${created.id}/issues`).send({ version: 2, lines: [{ productId: tile, quantity: '1' }] }).expect(400);
    await owner.post(`/v1/production/work-orders/${created.id}/issues`).send({ version: 2, lines: [{ productId: clay, quantity: '1300', batch: 'L1' }, { productId: glazeAlt, quantity: '15', batch: 'L1' }] }).expect(201);
    expect((await read()).materials).toMatchObject([{ issuedQty: '1300', shortQty: '0' }, { issuedQty: '15', shortQty: '0' }]);

    // Cancelling after issue is refused; scrap needs a reason; output enters stock; completion closes it.
    await owner.post(`/v1/production/work-orders/${created.id}/status`).send({ action: 'cancel', version: 3, reason: 'Changed plan' }).expect(409);
    await owner.post(`/v1/production/work-orders/${created.id}/reports`).send({ version: 3, producedQty: '60', scrapQty: '4' }).expect(400);
    await owner.post(`/v1/production/work-orders/${created.id}/reports`).send({ version: 3, producedQty: '60', scrapQty: '4', scrapReason: 'Cracked in kiln', batch: 'WO-LOT-1' }).expect(201);
    await owner.post(`/v1/production/work-orders/${created.id}/reports`).send({ version: 4, producedQty: '32', batch: 'WO-LOT-1', complete: true }).expect(201);
    const done = await read();
    expect(done).toMatchObject({ status: 'completed', producedQty: '92', scrapQty: '4', yield: { yieldPct: '95.83', planAttainmentPct: '92.00', flagged: false } });
    const stock = (await owner.get('/v1/inventory/stock').query({ q: 'TILE-PGVT-6060' }).expect(200)).body;
    expect(stock).toEqual(expect.arrayContaining([expect.objectContaining({ batch: 'WO-LOT-1', quantity: '92' })]));
    const moves = (await owner.get('/v1/inventory/movements').query({ productId: clay }).expect(200)).body;
    expect(moves[0]).toMatchObject({ kind: 'issue', quantity: '-1300', reference: created.number });
    await owner.post(`/v1/production/work-orders/${created.id}/reports`).send({ version: 5, producedQty: '1' }).expect(409);

    // Lot trace: the clay lot went into the work-order lot, and back again.
    expect((await owner.get('/v1/production/trace').query({ sku: 'RM-CLAY', batch: 'L1' }).expect(200)).body.nodes).toEqual(['TILE-PGVT-6060:WO-LOT-1']);
    expect((await owner.get('/v1/production/trace').query({ sku: 'TILE-PGVT-6060', batch: 'WO-LOT-1', direction: 'backward' }).expect(200)).body.nodes)
      .toEqual(expect.arrayContaining(['RM-CLAY:L1', 'RM-GLAZE-ALT:L1']));

    // MRP runs over the tenant's open orders and supply.
    expect((await owner.get('/v1/production/mrp').expect(200)).body).toMatchObject({ makeDays: 7, buyDays: 14, planned: expect.any(Array) });

    // Sales staff cannot see production; the other tenant cannot see this work order.
    const sales = await login(A_SALES);
    await sales.get('/v1/production/work-orders').expect(403);
    const other = await login(B_OWNER);
    await other.get(`/v1/production/work-orders/${created.id}`).expect(404);
    expect((await other.get('/v1/production/boms').expect(200)).body).toEqual([]);
  });
});
