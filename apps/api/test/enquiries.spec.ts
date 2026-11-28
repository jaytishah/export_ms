import { afterAll, describe, expect, it } from 'vitest';
import { closeDb } from '../src/db/client';
import { A_OWNER, A_SALES, B_OWNER, getApp, login } from './helpers';

const endpoint = '/v1/sales/enquiries';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

describe('manual sales enquiries', () => {
  it('saves and audits a buyer enquiry with exact product quantities and units', async () => {
    const owner = await login(A_OWNER);
    const buyer = (await owner.get('/v1/masters/buyer?q=Gulf%20Demo').expect(200)).body.rows[0];
    const product = (await owner.get('/v1/masters/product?q=TILE-PGVT-6060').expect(200)).body.rows[0];
    const title = 'Dubai enquiry for sample tiles';
    const notes = 'Please quote for delivery to Jebel Ali.';
    const { body: { id } } = await owner.post(endpoint).send({
      title, buyerId: buyer.id, notes, lines: [{ productId: product.id, quantity: '1000.125001' }],
    }).expect(201);
    const page = (await owner.get(endpoint).query({ q: title }).expect(200)).body;
    expect(page).toMatchObject({ total: 1, rows: [{
      id, title, buyerId: buyer.id, buyerName: buyer.legal_name, notes,
      lines: [{ productName: product.name, quantity: '1000.125001', unit: 'BOX' }],
    }] });
    const recordAudit = '/v1/audit/record';
    const changes = (await owner.get(recordAudit).query({ entity: 'sales.opportunity', id }).expect(200)).body;
    expect(changes).toMatchObject([{ action: 'insert', actorName: 'Demo Owner', after: { title } }]);

    const executive = await login(A_SALES);
    expect((await executive.get(endpoint).query({ q: title }).expect(200)).body.rows).toEqual([]);
    await executive.get(recordAudit).query({ entity: 'sales.opportunity', id }).expect(403);
    await executive.post(endpoint).send({ title, buyerId: buyer.id, lines: [{ productId: product.id, quantity: '1' }] }).expect(404);
    const otherTenant = await login(B_OWNER);
    expect((await otherTenant.get(endpoint).query({ q: title }).expect(200)).body.rows).toEqual([]);
    expect((await otherTenant.get(recordAudit).query({ entity: 'sales.opportunity', id }).expect(200)).body).toEqual([]);
    await otherTenant.post(endpoint).send({ title, buyerId: buyer.id, lines: [{ productId: product.id, quantity: '1' }] }).expect(404);
  });

  it('rejects a product from another workspace and an out-of-range quantity', async () => {
    const owner = await login(A_OWNER);
    const otherTenant = await login(B_OWNER);
    const buyer = (await owner.get('/v1/masters/buyer?q=Gulf%20Demo').expect(200)).body.rows[0];
    const otherProduct = (await otherTenant.get('/v1/masters/product').expect(200)).body.rows[0];
    const input = { title: 'Invalid enquiry lines', buyerId: buyer.id };
    await owner.post(endpoint).send({ ...input, lines: [{ productId: otherProduct.id, quantity: '1' }] }).expect(400);
    const product = (await owner.get('/v1/masters/product').expect(200)).body.rows[0];
    await owner.post(endpoint).send({ ...input, lines: [{ productId: product.id, quantity: '0.0000001' }] }).expect(400);
    expect((await owner.get(endpoint).query({ q: input.title }).expect(200)).body.total).toBe(0);
  });
});
