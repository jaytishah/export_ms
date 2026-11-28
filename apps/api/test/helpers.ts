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
