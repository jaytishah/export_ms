import { Body, Controller, Get, Injectable, Post, Req as R, Res } from '@nestjs/common';
import type { Response } from 'express';
import { hash, verify } from '@node-rs/argon2';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { and, eq, inArray } from 'drizzle-orm';
import {
  APP_NAME, AcceptInviteSchema, DEFAULT_PIPELINE_STAGES, LoginSchema, MfaCodeSchema, ROLE_TEMPLATES, SignupSchema, SwitchTenantSchema,
  type MeResponse,
} from '@jahaaz/shared';
import { sysDb } from '../db/client';
import { DEFAULT_SETTINGS, membership, mfaFactor, pipeline_stage, role, session, tenant, user } from '../db/schema';
import { config } from '../config';
import { runAsSystem } from './context';
import { AppError, badRequest } from './errors';
import { MfaPending, NoTenant, Public, SESSION_COOKIE, type Req } from './http';
import { randomToken, seal, sha256, unseal, uuidv7 } from './util';

authenticator.options = { window: 1 };

// ponytail: in-process attempt counter; move it to a PostgreSQL table when running more than one API instance.
const attempts = new Map<string, { n: number; until: number }>();
function throttle(key: string) {
  const now = Date.now();
  const a = attempts.get(key);
  if (a && a.until > now && a.n >= 5) throw new AppError(429, 'rate_limited', 'Too many attempts. Try again in a few minutes.');
  attempts.set(key, a && a.until > now ? { n: a.n + 1, until: a.until } : { n: 1, until: now + 10 * 60_000 });
}
const clearThrottle = (key: string) => attempts.delete(key);

const slug = (s: string) =>
  `${s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}-${randomToken(3).toLowerCase()}`;

@Injectable()
export class AuthService {
  /** Seed per-tenant role templates. Returns key → role id. */
  async seedRoles(tenantId: string): Promise<Record<string, string>> {
    const ids: Record<string, string> = {};
    for (const t of ROLE_TEMPLATES) {
      ids[t.key] = uuidv7();
      await sysDb().insert(role).values({
        id: ids[t.key], tenant_id: tenantId, key: t.key, name: t.name, permissions: t.permissions,
        scope: t.scope, mfa_required: t.mfaRequired, is_system: true,
      });
    }
    return ids;
  }

  async createTenant(name: string, ownerId: string): Promise<string> {
    const id = uuidv7();
    await runAsSystem(async () => {
      await sysDb().insert(tenant).values({ id, name, slug: slug(name), settings: DEFAULT_SETTINGS, created_by: ownerId });
      const roles = await this.seedRoles(id);
      await sysDb().insert(membership).values({ id: uuidv7(), tenant_id: id, user_id: ownerId, role_ids: [roles.owner!] });
      await sysDb().insert(pipeline_stage).values(DEFAULT_PIPELINE_STAGES.map((stage) => ({ ...stage, id: uuidv7(), tenant_id: id, created_by: ownerId })));
    }, { tenantId: id, userId: ownerId, actorType: 'user' });
    return id;
  }

  async createUser(email: string, name: string, password?: string): Promise<string> {
    const id = uuidv7();
    await sysDb().insert(user).values({ id, email: email.toLowerCase(), name, password_hash: password ? await hash(password) : null });
    return id;
  }

  /** MFA state a session needs in a tenant. */
  async mfaStateFor(userId: string, tenantId: string | null, alreadyVerified = false): Promise<'ok' | 'verify' | 'enrol'> {
    const [f] = await sysDb().select().from(mfaFactor).where(eq(mfaFactor.user_id, userId));
    if (f?.confirmed_at) return alreadyVerified ? 'ok' : 'verify';
    if (!tenantId) return 'ok';
    const [m] = await sysDb().select().from(membership).where(and(eq(membership.tenant_id, tenantId), eq(membership.user_id, userId)));
    if (!m?.role_ids.length) return 'ok';
    const roles = await sysDb().select().from(role).where(inArray(role.id, m.role_ids));
    return roles.some((r) => r.mfa_required) ? 'enrol' : 'ok';
  }

  async startSession(res: Response, userId: string, tenantId: string | null, meta: { ip?: string; ua?: string }) {
    const token = randomToken();
    await sysDb().insert(session).values({
      id: uuidv7(), token_hash: sha256(token), user_id: userId, tenant_id: tenantId,
      mfa_state: await this.mfaStateFor(userId, tenantId), ip: meta.ip, user_agent: meta.ua,
      expires_at: new Date(Date.now() + config.session.absoluteDays * 86400_000),
    });
    await sysDb().update(user).set({ last_login_at: new Date() }).where(eq(user.id, userId));
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, path: '/', maxAge: config.session.absoluteDays * 86400_000,
    });
  }

  async firstTenant(userId: string): Promise<string | null> {
    const [m] = await sysDb().select().from(membership)
      .where(and(eq(membership.user_id, userId), eq(membership.status, 'active'))).orderBy(membership.created_at).limit(1);
    return m?.tenant_id ?? null;
  }

  async me(req: Req): Promise<MeResponse> {
    const c = req.ctx;
    const [u] = await sysDb().select().from(user).where(eq(user.id, c.userId!));
    const ms = await sysDb().select({ id: tenant.id, name: tenant.name, settings: tenant.settings })
      .from(membership).innerJoin(tenant, eq(tenant.id, membership.tenant_id))
      .where(and(eq(membership.user_id, c.userId!), eq(membership.status, 'active')));
    const t = ms.find((m) => m.id === c.tenantId);
    return {
      user: { id: u!.id, email: u!.email, name: u!.name },
      mfa: c.mfa ?? 'ok',
      tenant: t ? { id: t.id, name: t.name, settings: t.settings as NonNullable<MeResponse['tenant']>['settings'] } : null,
      tenants: ms.map((m) => ({ id: m.id, name: m.name })),
      roles: c.roles,
      permissions: [...c.permissions],
      scope: c.scope,
    };
  }
}

@Controller('v1/auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  private meta(req: Req) {
    return { ip: req.ip, ua: req.headers['user-agent'] };
  }

  @Public() @Post('signup')
  async signup(@Body() body: unknown, @R() req: Req, @Res({ passthrough: true }) res: Response) {
    const b = SignupSchema.parse(body);
    const [exists] = await sysDb().select({ id: user.id }).from(user).where(eq(user.email, b.email.toLowerCase()));
    if (exists) throw new AppError(409, 'duplicate', 'An account with this email already exists. Sign in instead.');
    const userId = await this.auth.createUser(b.email, b.name, b.password);
    const tenantId = await this.auth.createTenant(b.companyName, userId);
    await this.auth.startSession(res, userId, tenantId, this.meta(req));
    return { ok: true };
  }

  @Public() @Post('login')
  async login(@Body() body: unknown, @R() req: Req, @Res({ passthrough: true }) res: Response) {
    const b = LoginSchema.parse(body);
    const key = `login:${b.email.toLowerCase()}:${req.ip}`;
    throttle(key);
    const [u] = await sysDb().select().from(user).where(eq(user.email, b.email.toLowerCase()));
    const ok = u?.password_hash && u.status === 'active' && (await verify(u.password_hash, b.password));
    if (!ok) throw new AppError(401, 'invalid_login', 'Email or password is incorrect');
    clearThrottle(key);
    await this.auth.startSession(res, u.id, await this.auth.firstTenant(u.id), this.meta(req));
    return { ok: true };
  }

  @MfaPending() @NoTenant() @Post('logout')
  async logout(@R() req: Req, @Res({ passthrough: true }) res: Response) {
    if (req.ctx.sessionId) await sysDb().update(session).set({ revoked_at: new Date() }).where(eq(session.id, req.ctx.sessionId));
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  }

  @MfaPending() @NoTenant() @Get('me')
  me(@R() req: Req) {
    return this.auth.me(req);
  }

  @MfaPending() @NoTenant() @Post('mfa/enrol/start')
  async enrolStart(@R() req: Req) {
    if (req.ctx.mfa === 'verify') throw badRequest('Two-factor is already set up');
    const [u] = await sysDb().select().from(user).where(eq(user.id, req.ctx.userId!));
    const secret = authenticator.generateSecret();
    await sysDb().insert(mfaFactor).values({ id: uuidv7(), user_id: u!.id, secret_enc: seal(secret) })
      .onConflictDoUpdate({ target: mfaFactor.user_id, set: { secret_enc: seal(secret), confirmed_at: null } });
    const otpauth = authenticator.keyuri(u!.email, APP_NAME, secret);
    return { otpauth, secret, qr: await QRCode.toDataURL(otpauth) };
  }

  @MfaPending() @NoTenant() @Post('mfa/enrol/confirm')
  async enrolConfirm(@Body() body: unknown, @R() req: Req) {
    const { code } = MfaCodeSchema.parse(body);
    const [f] = await sysDb().select().from(mfaFactor).where(eq(mfaFactor.user_id, req.ctx.userId!));
    if (!f || f.confirmed_at) throw badRequest('Start two-factor setup first');
    throttle(`mfa:${req.ctx.userId}`);
    if (!code || !authenticator.check(code, unseal(f.secret_enc))) throw new AppError(400, 'invalid_code', 'That code is not valid');
    const recovery = Array.from({ length: 8 }, () => randomToken(6));
    await sysDb().update(mfaFactor).set({ confirmed_at: new Date(), recovery_hashes: recovery.map(sha256) }).where(eq(mfaFactor.id, f.id));
    await sysDb().update(session).set({ mfa_state: 'ok' }).where(eq(session.id, req.ctx.sessionId!));
    clearThrottle(`mfa:${req.ctx.userId}`);
    return { recoveryCodes: recovery };
  }

  @MfaPending() @NoTenant() @Post('mfa/verify')
  async mfaVerify(@Body() body: unknown, @R() req: Req) {
    const { code, recoveryCode } = MfaCodeSchema.parse(body);
    const [f] = await sysDb().select().from(mfaFactor).where(eq(mfaFactor.user_id, req.ctx.userId!));
    if (!f?.confirmed_at) throw badRequest('Two-factor is not set up');
    throttle(`mfa:${req.ctx.userId}`);
    let ok = !!code && authenticator.check(code, unseal(f.secret_enc));
    if (!ok && recoveryCode) {
      const h = sha256(recoveryCode);
      ok = f.recovery_hashes.includes(h);
      if (ok) await sysDb().update(mfaFactor).set({ recovery_hashes: f.recovery_hashes.filter((x) => x !== h) }).where(eq(mfaFactor.id, f.id));
    }
    if (!ok) throw new AppError(400, 'invalid_code', 'That code is not valid');
    await sysDb().update(session).set({ mfa_state: 'ok' }).where(eq(session.id, req.ctx.sessionId!));
    clearThrottle(`mfa:${req.ctx.userId}`);
    return { ok: true };
  }

  @NoTenant() @Post('switch-tenant')
  async switchTenant(@Body() body: unknown, @R() req: Req) {
    const { tenantId } = SwitchTenantSchema.parse(body);
    const [m] = await sysDb().select().from(membership)
      .where(and(eq(membership.tenant_id, tenantId), eq(membership.user_id, req.ctx.userId!), eq(membership.status, 'active')));
    if (!m) throw new AppError(404, 'not_found', 'Workspace not found');
    const mfa = await this.auth.mfaStateFor(req.ctx.userId!, tenantId, req.ctx.mfa === 'ok');
    await sysDb().update(session).set({ tenant_id: tenantId, mfa_state: mfa }).where(eq(session.id, req.ctx.sessionId!));
    return { ok: true, mfa };
  }

  @Public() @Post('accept-invite')
  async acceptInvite(@Body() body: unknown, @R() req: Req, @Res({ passthrough: true }) res: Response) {
    const b = AcceptInviteSchema.parse(body);
    const [u] = await sysDb().select().from(user).where(eq(user.invite_token_hash, sha256(b.token)));
    if (!u || !u.invite_expires_at || u.invite_expires_at < new Date()) throw badRequest('This invitation link is invalid or has expired');
    await sysDb().update(user).set({
      name: b.name, password_hash: await hash(b.password), invite_token_hash: null, invite_expires_at: null,
    }).where(eq(user.id, u.id));
    await this.auth.startSession(res, u.id, await this.auth.firstTenant(u.id), this.meta(req));
    return { ok: true };
  }
}
