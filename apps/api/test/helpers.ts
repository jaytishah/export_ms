import type { TradeWorkspace } from '@jahaaz/shared';
import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { authenticator } from 'otplib';
import request from 'supertest';
import { createApp } from '../src/app';
import { sysDb } from '../src/db/client';
import { tenant, user } from '../src/db/schema';
import { DEMO } from '../src/seed/seed';

export const A_OWNER = 'owner@demo.jahaaz.local';
export const A_SALES = 'sales@demo.jahaaz.local';
export const B_OWNER = 'owner@tenant-b.jahaaz.local';

let app: INestApplication | undefined;
export async function getApp() {
  if (!app) {
    app = await createApp();
    await app.init();
  }
  return app;
}

/** Signed-in supertest agent. Completes TOTP for MFA users (demo seed secret). */
export async function login(email: string) {
  const a = request.agent((await getApp()).getHttpServer());
  await a.post('/v1/auth/login').send({ email, password: DEMO.password }).expect(201);
  const me = await a.get('/v1/auth/me').expect(200);
  if (me.body.mfa === 'verify') {
    await a.post('/v1/auth/mfa/verify').send({ code: authenticator.generate(DEMO.ownerTotpSecret) }).expect(201);
  }
  return a;
}

export async function tenantIdOf(name: string) {
  const [t] = await sysDb().select().from(tenant).where(eq(tenant.name, name));
  return t!.id;
}

export async function userIdOf(email: string) {
  const [u] = await sysDb().select().from(user).where(eq(user.email, email));
  return u!.id;
}

export type Agent = Awaited<ReturnType<typeof login>>;
export const first = async (agent: Agent, kind: string, q = '', extra: Record<string, string> = {}) =>
  (await agent.get(`/v1/masters/${kind}`).query({ q, ...extra }).expect(200)).body.rows[0].id as string;

/** A confirmed sales order for the demo buyer, to buy against. */
export async function salesOrderId(owner: Agent) {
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
