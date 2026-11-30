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

  it('warns about possible duplicate buyers by similar name in a country or same website, scoped for sales staff', async () => {
    const owner = await login(A_OWNER);
    const uae = (await owner.get('/v1/masters/country?q=United%20Arab%20Emirates').expect(200)).body.rows[0].id;
    const germany = (await owner.get('/v1/masters/country?q=Germany').expect(200)).body.rows[0].id;
    const check = (agent: typeof owner, query: Record<string, string>) => agent.get('/v1/sales/buyers/duplicates').query(query).expect(200).then((r) => r.body);

    expect((await check(owner, { name: 'Gulf Demo Building Material LLC', countryId: uae })).matches)
      .toEqual([expect.objectContaining({ legalName: 'Gulf Demo Building Materials LLC', reason: 'similar name' })]);
    expect((await check(owner, { name: 'Gulf Demo Building Material LLC', countryId: germany })).matches).toEqual([]);
    await owner.post('/v1/masters/buyer').send({ legal_name: 'Rhine Ceramics Trading GmbH', country_id: germany, website: 'https://www.rhine-ceramics.example/contact' }).expect(201);
    expect((await check(owner, { name: 'Totally different name', website: 'rhine-ceramics.example' })).matches)
      .toEqual([expect.objectContaining({ legalName: 'Rhine Ceramics Trading GmbH', reason: 'same website' })]);

    const sales = await login(A_SALES);
    expect(await check(sales, { name: 'Gulf Demo Building Material LLC', countryId: uae })).toEqual({ matches: [], hidden: 1 });
    expect(await check(await login(B_OWNER), { name: 'Gulf Demo Building Material LLC', countryId: uae })).toEqual({ matches: [], hidden: 0 });
  });
});
