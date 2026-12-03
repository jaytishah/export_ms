import {
  CallHandler, CanActivate, ExecutionContext, Injectable, NestInterceptor, SetMetadata, createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { NextFunction, Request, Response } from 'express';
import { and, eq, gt, inArray, isNull } from 'drizzle-orm';
import { from, lastValueFrom, type Observable } from 'rxjs';
import { sysDb } from '../db/client';
import { membership, role, session } from '../db/schema';
import { config } from '../config';
import { runInTenant, type Ctx } from './context';
import { AppError, forbidden } from './errors';
import { sha256, uuidv7 } from './util';

// Firebase Hosting forwards only a cookie named __session to Cloud Run, so the session cookie must use that name.
export const SESSION_COOKIE = '__session';
export type Req = Request & { ctx: Ctx };

// Route metadata
export const Public = () => SetMetadata('public', true);
/** Reachable while MFA is still pending (enrol/verify endpoints). */
export const MfaPending = () => SetMetadata('mfaPending', true);
/** Works without an active tenant (e.g. tenant switcher). */
export const NoTenant = () => SetMetadata('noTenant', true);
/** Handler manages its own transactions (SSE streams, long uploads). */
export const NoTx = () => SetMetadata('noTx', true);
export const Can = (...perms: string[]) => SetMetadata('perms', perms);

export const CurrentCtx = createParamDecorator((_: unknown, c: ExecutionContext) => c.switchToHttp().getRequest<Req>().ctx);

/** Resolve the context for a session: roles, permissions and scope in its tenant. */
export async function loadSessionCtx(token: string | undefined, requestId: string): Promise<Ctx> {
  const base: Ctx = { requestId, actorType: 'user', permissions: new Set(), scope: 'all', roles: [] };
  if (!token) return base;
  const now = new Date();
  const [s] = await sysDb().select().from(session)
    .where(and(eq(session.token_hash, sha256(token)), isNull(session.revoked_at), gt(session.expires_at, now)))
    .limit(1);
  if (!s) return base;
  const idleMs = config.session.idleHours * 3600_000;
  if (now.getTime() - s.last_seen_at.getTime() > idleMs) return base;
  if (now.getTime() - s.last_seen_at.getTime() > 60_000) {
    await sysDb().update(session).set({ last_seen_at: now }).where(eq(session.id, s.id));
  }
  const c: Ctx = { ...base, userId: s.user_id, sessionId: s.id, mfa: s.mfa_state as Ctx['mfa'] };
  if (!s.tenant_id) return c;
  const [m] = await sysDb().select().from(membership)
    .where(and(eq(membership.tenant_id, s.tenant_id), eq(membership.user_id, s.user_id), eq(membership.status, 'active')))
    .limit(1);
  if (!m) return c;
  const roles = m.role_ids.length ? await sysDb().select().from(role).where(inArray(role.id, m.role_ids)) : [];
  c.tenantId = s.tenant_id;
  c.roles = roles.map((r) => r.name);
  c.permissions = new Set(roles.flatMap((r) => r.permissions));
  c.scope = roles.some((r) => r.scope === 'all') ? 'all' : 'own';
  return c;
}

/** Express middleware: request id, CSRF origin check, session → req.ctx. */
export async function contextMiddleware(req: Request, res: Response, next: NextFunction) {
  try {
    const requestId = (req.headers['x-request-id'] as string) || uuidv7();
    res.setHeader('x-request-id', requestId);
    const origin = req.headers.origin;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin && origin !== config.webOrigin) {
      res.status(403).json({ code: 'forbidden', message: 'Cross-site request blocked', correlationId: requestId });
      return;
    }
    (req as Req).ctx = await loadSessionCtx(req.cookies?.[SESSION_COOKIE], requestId);
    next();
  } catch (e) {
    next(e);
  }
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector) {}
  canActivate(context: ExecutionContext): boolean {
    const get = <T>(k: string) => this.reflector.getAllAndOverride<T>(k, [context.getHandler(), context.getClass()]);
    if (get<boolean>('public')) return true;
    const { ctx } = context.switchToHttp().getRequest<Req>();
    if (!ctx.userId) throw new AppError(401, 'unauthenticated', 'Please sign in');
    if (ctx.mfa !== 'ok' && !get<boolean>('mfaPending')) throw new AppError(401, 'mfa_required', 'Complete two-factor sign-in first');
    if (!ctx.tenantId && !get<boolean>('noTenant')) throw new AppError(403, 'no_tenant', 'Choose a workspace first');
    const perms = get<string[]>('perms') ?? [];
    if (perms.some((p) => !ctx.permissions.has(p))) throw forbidden();
    return true;
  }
}

/** Wraps each request in one tenant-scoped transaction (RLS settings, audit attribution). */
@Injectable()
export class TxInterceptor implements NestInterceptor {
  constructor(private reflector: Reflector) {}
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (this.reflector.getAllAndOverride<boolean>('noTx', [context.getHandler(), context.getClass()])) return next.handle();
    const { ctx } = context.switchToHttp().getRequest<Req>();
    return from(runInTenant(ctx, () => lastValueFrom(next.handle(), { defaultValue: undefined })));
  }
}
