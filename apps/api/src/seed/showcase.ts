import 'reflect-metadata';
import { and, eq } from 'drizzle-orm';
import { authenticator } from 'otplib';
import { config } from '../config';
import { sysDb } from '../db/client';
import { membership, mfaFactor, role, user } from '../db/schema';
import { ensureStorage } from '../core/files';
import { randomToken, sha256 } from '../core/util';
import { DEMO, DEMO_TENANT, seedDemoBuyers, seedReference, seedTenant } from './seed';

/**
 * A shareable "Demo Ceramica" workspace on a live site: sample data plus one login on the Sales manager role
 * (sees everything, edits sales, no authenticator code). Unlike db:seed it never stores the published demo
 * password or TOTP secret: the owner gets throwaway random ones, and the shared login's password is chosen by
 * whoever opens the printed one-time link. Run after db:migrate:  node dist/seed/showcase.js
 */
DEMO.password = randomToken(24);
DEMO.ownerTotpSecret = authenticator.generateSecret();
const SHARED = `sales@${DEMO_TENANT.emailDomain}`; // demo.ts assigns buyers to this address

async function main() {
  await ensureStorage();
  await seedReference();
  await seedTenant(DEMO_TENANT);
  await seedDemoBuyers(`owner@${DEMO_TENANT.emailDomain}`);

  const [u] = await sysDb().select().from(user).where(eq(user.email, SHARED));
  const [m] = await sysDb().select().from(membership).where(eq(membership.user_id, u!.id));
  const [manager] = await sysDb().select().from(role).where(and(eq(role.tenant_id, m!.tenant_id), eq(role.key, 'sales_manager')));
  await sysDb().update(membership).set({ role_ids: [manager!.id] }).where(eq(membership.id, m!.id));
  await sysDb().delete(mfaFactor).where(eq(mfaFactor.user_id, u!.id));
  const token = randomToken();
  await sysDb().update(user).set({
    name: 'Demo visitor', password_hash: null, invite_token_hash: sha256(token), invite_expires_at: new Date(Date.now() + 7 * 86400_000),
  }).where(eq(user.id, u!.id));
  console.log(JSON.stringify({ level: 'info', msg: 'showcase ready once demo activity finishes', email: SHARED, setPasswordLink: `${config.webOrigin}/accept-invite?token=${token}` }));

  // Enquiries, orders, shipments etc., signed in as the owner with the throwaway password set above.
  await import('./demo');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
