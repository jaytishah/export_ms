import { afterAll, describe, expect, it } from 'vitest';
import { addMonths } from '@jahaaz/shared';
import { like } from 'drizzle-orm';
import { closeDb, sysDb } from '../src/db/client';
import { notification } from '../src/db/schema';
import { A_OWNER, getApp, login, salesOrderId } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

const day = (offset: number) => new Date(Date.now() + 5.5 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
type Clock = { subject_type: string; subject_id: string; due_at: string; status: string };

describe('FEMA realisation clocks (6.3.6)', () => {
  it('pins the period to the shipment date, adds the Reg 13 clock, and closes both when paid', async () => {
    const owner = await login(A_OWNER);
    const order = await salesOrderId(owner);
    const [s] = (await owner.get('/v1/shipments').query({ q: order.number }).expect(200)).body;
    const clocksFor = async () => ((await owner.get('/v1/clocks').expect(200)).body as Clock[])
      .filter((c) => c.subject_id === s.id && /realisation|fema_reg13/.test(c.subject_type))
      .reduce<Record<string, Clock>>((m, c) => ({ ...m, [c.subject_type.split('.')[2]!]: c }), {});
    const dueDay = (c?: Clock) => c && new Date(new Date(c.due_at).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

    // Shipped in Jan 2024 under the 9-month rule: due Oct 2024, a year past that is long gone → advance or LC only.
    await owner.post(`/v1/shipments/${s.id}/milestones`).send({ kind: 'leo', occurredOn: '2024-01-10' }).expect(201);
    let c = await clocksFor();
    expect(dueDay(c.realisation)).toBe('2024-10-10');
    expect(dueDay(c.fema_reg13)).toBe('2025-10-10');
    expect(c.fema_reg13!.status).toBe('breached');
    expect((await owner.get('/v1/finance/caution').expect(200)).body).toMatchObject({ restricted: true, shipments: [s.number] });
    // Alerts say overdue / due soon (not "expired"), since most clocks are not licence expiries.
    expect((await sysDb().select().from(notification).where(like(notification.title, `%${s.number}: realise%`))).map((n) => n.title.split(':')[0]))
      .toContain('Overdue');

    // Departure overrides LEO as the shipment date. May 2026 falls in the 15-month relief window.
    await owner.post(`/v1/shipments/${s.id}/milestones`).send({ kind: 'departed', occurredOn: '2026-05-10' }).expect(201);
    c = await clocksFor();
    expect(dueDay(c.realisation)).toBe('2027-08-10');
    expect((await owner.get('/v1/finance/caution').expect(200)).body).toMatchObject({ restricted: false });

    // From 1 Oct 2026 the period is back to 9 months.
    await owner.post(`/v1/shipments/${s.id}/milestones`).send({ kind: 'departed', occurredOn: day(-20) }).expect(201);
    c = await clocksFor();
    expect(dueDay(c.realisation)).toBe(addMonths(day(-20), 9));

    // Paying in full closes both clocks.
    const row = ((await owner.get('/v1/finance/realisation').expect(200)).body as { shipmentId: string; currency: string; outstandingFc: string }[])
      .find((r) => r.shipmentId === s.id)!;
    await owner.post('/v1/finance/remittances').send({
      receivedOn: day(0), currency: row.currency, amountFc: row.outstandingFc, inrRate: '84.5', bankChargesFc: '0', reference: 'TT-REAL-1',
      allocations: [{ shipmentId: s.id, amountFc: row.outstandingFc }],
    }).expect(201);
    expect(await clocksFor()).toEqual({});
  });
});
