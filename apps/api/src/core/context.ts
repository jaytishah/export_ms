import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';
import { appDb, sysDb, type Tx } from '../db/client';

export type ActorType = 'user' | 'system' | 'api' | 'agent' | 'partner';

export interface Ctx {
  requestId: string;
  actorType: ActorType;
  userId?: string;
  tenantId?: string;
  sessionId?: string;
  mfa?: 'ok' | 'verify' | 'enrol';
  permissions: Set<string>;
  scope: 'all' | 'own';
  roles: string[];
  tx?: Tx;
}

const als = new AsyncLocalStorage<Ctx>();

export function ctx(): Ctx {
  const c = als.getStore();
  if (!c) throw new Error('No request context');
  return c;
}

/** The current transaction. Every query in a request goes through it so RLS settings apply. */
export function db(): Tx {
  const c = ctx();
  if (!c.tx) throw new Error('No transaction in context');
  return c.tx;
}

export const can = (perm: string) => ctx().permissions.has(perm);

async function applySettings(tx: Tx, c: Ctx) {
  await tx.execute(sql`select
    set_config('app.tenant_id', ${c.tenantId ?? ''}, true),
    set_config('app.user_id', ${c.userId ?? ''}, true),
    set_config('app.actor_type', ${c.actorType}, true),
    set_config('app.actor_id', ${c.userId ?? ''}, true),
    set_config('app.request_id', ${c.requestId}, true)`);
}

/** Run `fn` in one app-role transaction scoped to the context's tenant (RLS applies). */
export function runInTenant<T>(c: Omit<Ctx, 'tx'>, fn: () => Promise<T>): Promise<T> {
  return appDb().transaction(async (tx) => {
    const full = { ...c, tx };
    await applySettings(tx, full);
    return als.run(full, fn);
  });
}

/**
 * Run `fn` as the owner role (RLS bypassed). Only for identity, platform seed, outbox relay
 * and clock sweeper (ARCHITECTURE §5). Tenant settings are still applied so audit rows are attributed.
 */
export function runAsSystem<T>(fn: () => Promise<T>, c: Partial<Ctx> = {}): Promise<T> {
  const full: Ctx = {
    requestId: c.requestId ?? 'system',
    actorType: c.actorType ?? 'system',
    userId: c.userId,
    tenantId: c.tenantId,
    permissions: c.permissions ?? new Set(),
    scope: 'all',
    roles: [],
  };
  return sysDb().transaction(async (tx) => {
    full.tx = tx;
    await applySettings(tx, full);
    return als.run(full, fn);
  });
}

/** System actor with every permission inside one tenant (seed, consumers, jobs). */
export function systemCtx(tenantId: string, requestId = 'system'): Omit<Ctx, 'tx'> {
  return { requestId, actorType: 'system', tenantId, permissions: new Set(['*']), scope: 'all', roles: [] };
}
