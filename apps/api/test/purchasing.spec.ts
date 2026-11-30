import { afterAll, describe, expect, it } from 'vitest';
import type { PurchaseOrderView, SavePurchaseOrder, TradeWorkspace } from '@jahaaz/shared';
import { closeDb } from '../src/db/client';
import { A_OWNER, A_SALES, B_OWNER, getApp, login } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

type Agent = Awaited<ReturnType<typeof login>>;
const first = async (agent: Agent, kind: string, q = '', extra: Record<string, string> = {}) =>
  (await agent.get(`/v1/masters/${kind}`).query({ q, ...extra }).expect(200)).body.rows[0].id as string;

/** A confirmed sales order for the demo buyer, to buy against. */
async function salesOrderId(owner: Agent) {
  const [buyerId, productId, entityId, currencyId, incotermId] = await Promise.all([
    first(owner, 'buyer', 'Gulf Demo'), first(owner, 'product', 'TILE-PGVT-6060'), first(owner, 'legal_entity'),
    first(owner, 'currency', 'USD'), first(owner, 'term', 'CIF'),
  ]);
  const { body: { id } } = await owner.post('/v1/sales/enquiries').send({ title: 'Order to buy against', buyerId, lines: [{ productId, quantity: '100' }] }).expect(201);
  const path = `/v1/sales/enquiries/${id}/trade`;
  const read = async (): Promise<TradeWorkspace> => (await owner.get(path).expect(200)).body;
  const [{ lineId }] = (await read()).enquiry.lines;
  await owner.post(`${path}/quote`).send({
    expectedRevision: 0, entityId, currencyId, incotermId, namedPlace: 'Jebel Ali', paymentTerms: 'TT',
    validUntil: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10), fxRate: '80', fxBufferPct: '0', marginPct: '20',
    freightInr: '0', insuranceInr: '0', taxTreatment: 'lut', lines: [{ lineId, unitCostInr: '400' }],
  }).expect(201);
  for (const action of ['approve', 'mark_sent'] as const) await owner.post(`${path}/quote/status`).send({ action, revision: 1 }).expect(201);
  await owner.post(`${path}/quote/status`).send({ action: 'accept', revision: 1, reference: 'Email' }).expect(201);
  await owner.post(`${path}/proforma`).send({}).expect(201);
  await owner.post(`${path}/order`).send({}).expect(201);
  const order = (await read()).order!;
  return { enquiryId: id as string, number: order.number, id: order.id };
}

describe('purchase orders', () => {
  it('drafts, edits, approves, sends and cancels a back-to-back PO with totals, PDF and isolation', async () => {
    const owner = await login(A_OWNER);
    const [entityId, supplierId, chaId, buyerId, locationId, productId] = await Promise.all([
      first(owner, 'legal_entity'), first(owner, 'party', 'Sample Packaging Supplies'), first(owner, 'party', 'Sample CHA'),
      first(owner, 'buyer', 'Gulf Demo'), first(owner, 'location', 'Morbi'), first(owner, 'product', 'TILE-PGVT-6060'),
    ]);
    const so = await salesOrderId(owner);
    const picked = (await owner.get('/v1/purchasing/sales-orders').query({ q: so.number }).expect(200)).body;
    expect(picked).toEqual([{ id: so.id, number: so.number, buyerName: 'Gulf Demo Building Materials LLC' }]);
    expect((await owner.get(`/v1/purchasing/sales-orders/${so.id}/lines`).expect(200)).body).toMatchObject([{ productId, quantity: '100', unit: 'BOX' }]);

    const draft: SavePurchaseOrder = {
      expectedVersion: 0, entityId, supplierId, deliveryLocationId: locationId,
      expectedDate: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10), terms: 'Deliver palletised; 30 days credit.',
      salesOrderId: so.id, lines: [{ productId, quantity: '100', unitPrice: '380.50', gstPct: '18' }],
    };
    await owner.post('/v1/purchasing/orders').send({ ...draft, supplierId: chaId }).expect(400);
    await owner.post('/v1/purchasing/orders').send({ ...draft, supplierId: buyerId }).expect(400);
    await owner.post('/v1/purchasing/orders').send({ ...draft, salesOrderId: entityId }).expect(400);
    await owner.post('/v1/purchasing/orders').send({ ...draft, lines: [{ ...draft.lines[0]!, gstPct: '17' }] }).expect(400);

    const { body: created } = await owner.post('/v1/purchasing/orders').send(draft).expect(201);
    expect(created.number).toMatch(/^PO\/GJ\/26-27\/\d{3}$/);
    const read = async (): Promise<PurchaseOrderView> => (await owner.get(`/v1/purchasing/orders/${created.id}`).expect(200)).body;
    expect(await read()).toMatchObject({
      status: 'draft', version: 1, supplierName: 'Sample Packaging Supplies', deliveryLocation: 'Morbi plant',
      salesOrder: { id: so.id, number: so.number, enquiryId: so.enquiryId },
      taxable: '38050.00', gst: '6849.00', total: '44899.00', lines: [{ quantity: '100.000000', unitPrice: '380.5000', gstPct: '18', unit: 'BOX' }],
    });
    await owner.get(`/v1/purchasing/orders/${created.id}/pdf`).expect(409);

    await owner.put(`/v1/purchasing/orders/${created.id}`).send({ ...draft, expectedVersion: 1, lines: [{ ...draft.lines[0]!, quantity: '120' }] }).expect(200);
    await owner.put(`/v1/purchasing/orders/${created.id}`).send({ ...draft, expectedVersion: 1 }).expect(409);
    expect((await read()).total).toBe('53878.80');

    await owner.post(`/v1/purchasing/orders/${created.id}/status`).send({ action: 'mark_sent', version: 2 }).expect(409);
    await owner.post(`/v1/purchasing/orders/${created.id}/status`).send({ action: 'approve', version: 2 }).expect(201);
    await owner.put(`/v1/purchasing/orders/${created.id}`).send({ ...draft, expectedVersion: 3 }).expect(409);
    await owner.post(`/v1/purchasing/orders/${created.id}/status`).send({ action: 'mark_sent', version: 3 }).expect(201);
    const pdf = (await owner.get(`/v1/purchasing/orders/${created.id}/pdf`).expect(200).expect('content-type', /pdf/)).body as Buffer;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    await owner.post(`/v1/purchasing/orders/${created.id}/status`).send({ action: 'cancel', version: 4 }).expect(400);
    await owner.post(`/v1/purchasing/orders/${created.id}/status`).send({ action: 'cancel', version: 4, reason: 'Supplier cannot meet date' }).expect(201);
    expect(await read()).toMatchObject({ status: 'cancelled', cancelReason: 'Supplier cannot meet date' });

    const list = (await owner.get('/v1/purchasing/orders').query({ salesOrderId: so.id }).expect(200)).body;
    expect(list).toMatchObject({ total: 1, rows: [{ number: created.number, status: 'cancelled', total: '53878.80', supplierName: 'Sample Packaging Supplies', salesOrderNumber: so.number }] });

    await (await login(A_SALES)).get('/v1/purchasing/orders').expect(403);
    const other = await login(B_OWNER);
    await other.get(`/v1/purchasing/orders/${created.id}`).expect(404);
    expect((await other.get('/v1/purchasing/orders').query({ q: created.number }).expect(200)).body.total).toBe(0);
  });
});
