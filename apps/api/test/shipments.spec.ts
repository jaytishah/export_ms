import { afterAll, describe, expect, it } from 'vitest';
import type { ShipmentView } from '@jahaaz/shared';
import { closeDb } from '../src/db/client';
import { A_OWNER, A_SALES, B_OWNER, getApp, login, salesOrderId } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

const day = (offset: number) => new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

describe('shipments (Stage 4)', () => {
  it('books a shipment, tracks milestones to delivery, clocks cut-offs and estimates port charges', async () => {
    const owner = await login(A_OWNER);
    const order = await salesOrderId(owner);
    const [row] = (await owner.get('/v1/shipments').query({ q: order.number }).expect(200)).body;
    expect(row).toMatchObject({ salesOrderNumber: order.number, state: 'planned', containers: 0 });
    const path = `/v1/shipments/${row.id}`;
    const read = async (): Promise<ShipmentView> => (await owner.get(path).expect(200)).body;

    const booking = {
      mode: 'sea_fcl', carrier: 'Sample Line', bookingNo: 'BK-0001', vessel: 'MV Sample', voyage: '012W',
      portOfLoading: 'Mundra', portOfDischarge: 'Jebel Ali', etd: day(5), eta: day(15),
      docCutoff: `${day(2)}T17:00`, vgmCutoff: `${day(3)}T12:00`, gateCutoff: `${day(4)}T18:00`,
      freeDaysDemurrage: 4, freeDaysDetention: 7, demurrageRateInr: '1500', detentionRateInr: '800',
      containers: [{ number: 'CSQU3054383', type: '20GP', seal: 'SL-1' }],
    };
    await owner.put(`${path}/booking`).send({ ...booking, version: 99 }).expect(409);
    await owner.put(`${path}/booking`).send({ ...booking, version: 1, containers: [{ number: 'CSQU3054384', type: '20GP' }] }).expect(400);
    await owner.put(`${path}/booking`).send({ ...booking, version: 1 }).expect(200);
    expect(await read()).toMatchObject({ state: 'booked', mode: 'sea_fcl', containers: 1, booking: { bookingNo: 'BK-0001' } });

    const clocks = (await owner.get('/v1/clocks').expect(200)).body as { subject_id: string; title: string }[];
    expect(clocks.filter((c) => c.subject_id === row.id).map((c) => c.title).sort()).toEqual([
      `${row.number}: VGM cut-off`, `${row.number}: documents cut-off`, `${row.number}: gate-in cut-off`,
    ].sort());

    await owner.post(`${path}/milestones`).send({ kind: 'stuffed', occurredOn: day(1) }).expect(400); // future
    for (const [kind, offset] of [['stuffed', -20], ['gate_in', -19], ['departed', -18], ['discharged', -10], ['gate_out', -3]] as const) {
      await owner.post(`${path}/milestones`).send({ kind, occurredOn: day(offset) }).expect(201);
    }
    const arrived = await read();
    expect(arrived.state).toBe('arrived');
    // discharged day −10 → gate-out day −3 = 8 days, 4 free → 4 × 1500; detention running from −3 to today = 4 days, within 7 free
    expect(arrived.charges).toMatchObject({ demurrageDays: 4, demurrageInr: '6000.00', detentionDays: 0, running: true });
    // Sailing closes the cut-off clocks (the realisation clocks it starts are covered in realisation.spec).
    expect(((await owner.get('/v1/clocks').expect(200)).body as { subject_id: string; subject_type: string }[])
      .some((c) => c.subject_id === row.id && /Cutoff$/.test(c.subject_type))).toBe(false);

    await owner.post(`${path}/milestones`).send({ kind: 'delivered', occurredOn: day(-2), note: 'POD signed' }).expect(201);
    expect((await read()).state).toBe('delivered');
    expect((await owner.get('/v1/shipments').query({ state: 'delivered', q: order.number }).expect(200)).body).toHaveLength(1);

    await (await login(B_OWNER)).get(path).expect(404);
    await (await login(A_SALES)).post(`${path}/milestones`).send({ kind: 'closed', occurredOn: day(0) }).expect(403);
  });
});
