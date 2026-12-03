import { afterAll, describe, expect, it } from 'vitest';
import type { PurchaseOrderView, SavePurchaseOrder } from '@jahaaz/shared';
import { eq } from 'drizzle-orm';
import { db, runInTenant, systemCtx } from '../src/core/context';
import { closeDb } from '../src/db/client';
import { stockEntry } from '../src/db/schema';
import { A_OWNER, A_SALES, B_OWNER, first, getApp, login, salesOrderId, tenantIdOf } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});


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

  it('receives goods against a sent PO into stock, records rejects, refuses over-receipt and closes when complete', async () => {
    const owner = await login(A_OWNER);
    const [entityId, supplierId, locationId, productId] = await Promise.all([
      first(owner, 'legal_entity'), first(owner, 'party', 'Sample Packaging Supplies'), first(owner, 'location', 'Morbi'), first(owner, 'product', 'TILE-PGVT-6060'),
    ]);
    const stockOf = async () => ((await owner.get('/v1/inventory/stock').query({ q: 'TILE-PGVT-6060' }).expect(200)).body as { batch: string | null; quantity: string }[])
      .filter((row) => row.batch === 'LOT-A' || row.batch === 'LOT-B');
    const { body: created } = await owner.post('/v1/purchasing/orders').send({
      expectedVersion: 0, entityId, supplierId, deliveryLocationId: locationId, expectedDate: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10),
      lines: [{ productId, quantity: '100', unitPrice: '10', gstPct: '18' }],
    }).expect(201);
    const path = `/v1/purchasing/orders/${created.id}`;
    const read = async () => (await owner.get(path).expect(200)).body;
    const lineId = (await read()).lines[0].lineId;
    const today = new Date().toISOString().slice(0, 10);
    const grn = (version: number, lines: object[]) => owner.post(`${path}/receipts`).send({ poVersion: version, receivedOn: today, supplierChallan: 'DC-7781', lines });

    await grn(1, [{ poLineId: lineId, receivedQty: '10', acceptedQty: '10' }]).expect(409);
    await owner.post(`${path}/status`).send({ action: 'approve', version: 1 }).expect(201);
    await owner.post(`${path}/status`).send({ action: 'mark_sent', version: 2 }).expect(201);
    await grn(3, [{ poLineId: lineId, receivedQty: '60', acceptedQty: '55' }]).expect(400);
    await grn(3, [{ poLineId: lineId, receivedQty: '60', acceptedQty: '61', rejectReason: 'x' }]).expect(400);
    const first1 = await grn(3, [{ poLineId: lineId, receivedQty: '60', acceptedQty: '55', rejectReason: 'Broken in transit', batch: 'LOT-A' }]).expect(201);
    expect(first1.body).toMatchObject({ number: expect.stringMatching(/^GRN\/GJ\/26-27\/\d{3}$/), closed: false });
    expect(await read()).toMatchObject({ status: 'sent', lines: [{ receivedQty: '60.000000' }], receipts: [{ supplierChallan: 'DC-7781', locationName: 'Morbi plant',
      lines: [{ receivedQty: '60.000000', acceptedQty: '55.000000', rejectedQty: '5.000000', rejectReason: 'Broken in transit', batch: 'LOT-A' }] }] });
    expect(await stockOf()).toEqual([expect.objectContaining({ batch: 'LOT-A', quantity: '55', locationName: 'Morbi plant' })]);

    await grn(4, [{ poLineId: lineId, receivedQty: '41', acceptedQty: '41', batch: 'LOT-B' }]).expect(400);
    const second = await grn(4, [{ poLineId: lineId, receivedQty: '40', acceptedQty: '40', batch: 'LOT-B' }]).expect(201);
    expect(second.body.closed).toBe(true);
    expect((await read()).status).toBe('closed');
    expect((await stockOf()).map((row) => row.quantity).sort()).toEqual(['40', '55']);

    const context = { ...systemCtx(await tenantIdOf('Demo Ceramica')) };
    await expect(runInTenant(context, () => db().update(stockEntry).set({ quantity: '999' }).where(eq(stockEntry.ref_id, first1.body.id))))
      .rejects.toMatchObject({ cause: { code: '42501' } });
    await expect(runInTenant(context, () => db().delete(stockEntry).where(eq(stockEntry.ref_id, first1.body.id))))
      .rejects.toMatchObject({ cause: { code: '42501' } });

    await (await login(A_SALES)).get('/v1/inventory/stock').expect(403);
    const other = await login(B_OWNER);
    expect((await other.get('/v1/inventory/stock').query({ q: 'TILE-PGVT-6060' }).expect(200)).body).toEqual([]);
    await other.post(`${path}/receipts`).send({ poVersion: 5, receivedOn: today, lines: [{ poLineId: lineId, receivedQty: '1', acceptedQty: '1' }] }).expect(404);
  });

  it('starts the merchant-export 90-day clock on a 0.1% GST receipt and closes it when the order ships', async () => {
    const owner = await login(A_OWNER);
    const so = await salesOrderId(owner);
    const [entityId, supplierId, locationId, productId] = await Promise.all([
      first(owner, 'legal_entity'), first(owner, 'party', 'Sample Packaging Supplies'), first(owner, 'location', 'Morbi'), first(owner, 'product', 'TILE-PGVT-6060'),
    ]);
    const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    const { body: created } = await owner.post('/v1/purchasing/orders').send({
      expectedVersion: 0, entityId, supplierId, deliveryLocationId: locationId, expectedDate: today, salesOrderId: so.id,
      lines: [{ productId, quantity: '10', unitPrice: '300', gstPct: '0.1' }],
    }).expect(201);
    const path = `/v1/purchasing/orders/${created.id}`;
    await owner.post(`${path}/status`).send({ action: 'approve', version: 1 }).expect(201);
    await owner.post(`${path}/status`).send({ action: 'mark_sent', version: 2 }).expect(201);
    const lineId = (await owner.get(path).expect(200)).body.lines[0].lineId;
    await owner.post(`${path}/receipts`).send({ poVersion: 3, receivedOn: today, lines: [{ poLineId: lineId, receivedQty: '10', acceptedQty: '10' }] }).expect(201);

    const merchantClock = async () => ((await owner.get('/v1/clocks').expect(200)).body as { subject_type: string; subject_id: string; due_at: string }[])
      .find((c) => c.subject_id === created.id && c.subject_type === 'ord.purchase_order.merchant_export');
    const c = await merchantClock();
    expect(new Date(new Date(c!.due_at).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10))
      .toBe(new Date(Date.parse(`${today}T00:00:00Z`) + 90 * 86_400_000).toISOString().slice(0, 10));

    const [shipment] = (await owner.get('/v1/shipments').query({ q: so.number }).expect(200)).body;
    await owner.post(`/v1/shipments/${shipment.id}/milestones`).send({ kind: 'leo', occurredOn: today }).expect(201);
    expect(await merchantClock()).toBeUndefined();
  });

  it('adjusts and transfers stock with reasons, never below zero, and shows the movement history', async () => {
    // Builds on the previous test, which left 55 boxes of LOT-A at Morbi plant.
    const owner = await login(A_OWNER);
    const [entityId, morbi, productId] = await Promise.all([first(owner, 'legal_entity'), first(owner, 'location', 'Morbi'), first(owner, 'product', 'TILE-PGVT-6060')]);
    const { body: godown } = await owner.post('/v1/masters/location').send({ legal_entity_id: entityId, name: `Mundra godown ${Date.now()}`, kind: 'warehouse' }).expect(201);
    const balance = async (locationId: string) => ((await owner.get('/v1/inventory/stock').query({ q: 'TILE-PGVT-6060', locationId }).expect(200)).body as { batch: string; quantity: string }[])
      .find((row) => row.batch === 'LOT-A')?.quantity ?? '0';

    await owner.post('/v1/inventory/adjustments').send({ productId, locationId: morbi, batch: 'LOT-A', quantity: '-5' }).expect(400);
    await owner.post('/v1/inventory/adjustments').send({ productId, locationId: morbi, batch: 'LOT-A', quantity: '-5', reason: 'Breakage found in count' }).expect(201);
    await owner.post('/v1/inventory/adjustments').send({ productId, locationId: morbi, batch: 'LOT-A', quantity: '-100', reason: 'Too much' }).expect(400);
    expect(await balance(morbi)).toBe('50');

    const move = { productId, fromLocationId: morbi, toLocationId: godown.id, batch: 'LOT-A', note: 'For container stuffing' };
    await owner.post('/v1/inventory/transfers').send({ ...move, toLocationId: morbi, quantity: '1' }).expect(400);
    await owner.post('/v1/inventory/transfers').send({ ...move, quantity: '51' }).expect(400);
    await owner.post('/v1/inventory/transfers').send({ ...move, quantity: '20' }).expect(201);
    expect([await balance(morbi), await balance(godown.id)]).toEqual(['30', '20']);

    const history = (await owner.get('/v1/inventory/movements').query({ productId, locationId: morbi }).expect(200)).body;
    expect(history.slice(0, 2)).toMatchObject([
      { kind: 'transfer', quantity: '-20', note: 'For container stuffing', createdBy: 'Demo Owner' },
      { kind: 'adjustment', quantity: '-5', note: 'Breakage found in count' },
    ]);
    expect(history.some((m: { kind: string; reference: string | null }) => m.kind === 'receipt' && /^GRN\//.test(m.reference ?? ''))).toBe(true);

    await (await login(A_SALES)).post('/v1/inventory/adjustments').send({ productId, locationId: morbi, quantity: '1', reason: 'x y z' }).expect(403);
    await (await login(B_OWNER)).post('/v1/inventory/adjustments').send({ productId, locationId: morbi, quantity: '1', reason: 'Not ours' }).expect(400);
  });

  it('suggests a reorder when stock on hand plus open orders falls below the reorder level', async () => {
    const owner = await login(A_OWNER);
    const productId = await first(owner, 'product', 'TILE-PGVT-6060');
    const item = (await owner.get(`/v1/masters/product/${productId}`).expect(200)).body;
    const stockNow = (await owner.get('/v1/inventory/stock').query({ q: 'TILE-PGVT-6060' }).expect(200)).body
      .reduce((n: number, r: { quantity: string }) => n + Number(r.quantity), 0);
    const level = String(Math.ceil(stockNow) + 1_000_000);
    await owner.patch(`/v1/masters/product/${productId}`).send({ reorder_level: level, reorder_qty: '5000000', version: item.version }).expect(200);
    const [row] = (await owner.get('/v1/inventory/reorder').expect(200)).body.filter((r: { productId: string }) => r.productId === productId);
    expect(row).toMatchObject({ reorderLevel: level, suggestedQty: '5000000' });
    expect(Number(row.onHand) + Number(row.onOrder)).toBeLessThan(Number(level));
    expect((await (await login(B_OWNER)).get('/v1/inventory/reorder').expect(200)).body.some((r: { productId: string }) => r.productId === productId)).toBe(false);
    await (await login(A_SALES)).get('/v1/inventory/reorder').expect(403);
  });

  it('reserves stock for a sales order so nothing else can take it, until released', async () => {
    const owner = await login(A_OWNER);
    const [morbi, productId] = await Promise.all([first(owner, 'location', 'Morbi'), first(owner, 'product', 'TILE-PGVT-6060')]);
    const [order] = (await owner.get('/v1/inventory/reservations/orders').expect(200)).body;
    expect(order).toBeTruthy();
    const place = { productId, locationId: morbi, batch: 'RES-1' };
    await owner.post('/v1/inventory/adjustments').send({ ...place, quantity: '10', reason: 'Opening stock for reservation' }).expect(201);
    const { body: { id } } = await owner.post('/v1/inventory/reservations').send({ ...place, salesOrderId: order.id, quantity: '6' }).expect(201);
    const row = (await owner.get('/v1/inventory/stock').query({ q: 'TILE-PGVT-6060' }).expect(200)).body
      .find((r: { batch: string | null; locationId: string }) => r.batch === 'RES-1' && r.locationId === morbi);
    expect(row).toMatchObject({ quantity: '10', reserved: '6', available: '4' });
    await owner.post('/v1/inventory/reservations').send({ ...place, salesOrderId: order.id, quantity: '5' }).expect(400);
    await owner.post('/v1/inventory/adjustments').send({ ...place, quantity: '-5', reason: 'Would eat reserved stock' }).expect(400);
    expect((await owner.get('/v1/inventory/reservations').query({ salesOrderId: order.id }).expect(200)).body.map((r: { id: string }) => r.id)).toContain(id);
    await (await login(B_OWNER)).post(`/v1/inventory/reservations/${id}/release`).expect(404);
    await owner.post(`/v1/inventory/reservations/${id}/release`).expect(201);
    await owner.post(`/v1/inventory/reservations/${id}/release`).expect(404);
    await owner.post('/v1/inventory/adjustments').send({ ...place, quantity: '-10', reason: 'Reservation released, stock written off' }).expect(201);
  });
});
