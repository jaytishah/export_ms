import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { InviteSchema, MemberUpdateSchema, PERMISSIONS, RoleSchema } from '@jahaaz/shared';
import { deadLetter, jobRun, membership, role, user } from '../db/schema';
import { sysDb } from '../db/client';
import { config } from '../config';
import { ctx, db } from '../core/context';
import { badRequest, notFound } from '../core/errors';
import { Can } from '../core/http';
import { sendMail } from '../core/platform';
import { randomToken, sha256, uuidv7 } from '../core/util';
import { enqueue, type QueueName } from '../jobs/queues';

@Controller('v1/admin')
export class AdminController {
  @Get('permissions')
  permissions() {
    return PERMISSIONS;
  }

  @Get('users') @Can('admin.users')
  users() {
    return db().select({
      userId: user.id, email: user.email, name: user.name, lastLoginAt: user.last_login_at, invited: sql<boolean>`${user.password_hash} is null`,
      membershipId: membership.id, roleIds: membership.role_ids, status: membership.status, version: membership.version,
    }).from(membership).innerJoin(user, eq(user.id, membership.user_id)).orderBy(user.name);
  }

  /** Invite: identity rows are written as owner (users are global), membership under tenant RLS. */
  @Post('users/invite') @Can('admin.users')
  async invite(@Body() body: unknown) {
    const b = InviteSchema.parse(body);
    const c = ctx();
    const roles = await db().select({ id: role.id }).from(role);
    if (b.roleIds.some((r) => !roles.some((x) => x.id === r))) throw badRequest('Unknown role');
    const email = b.email.toLowerCase();
    let [u] = await sysDb().select().from(user).where(eq(user.email, email));
    let link: string | undefined;
    if (!u) {
      const token = randomToken();
      [u] = await sysDb().insert(user).values({
        id: uuidv7(), email, name: b.name, invite_token_hash: sha256(token), invite_expires_at: new Date(Date.now() + 7 * 86400_000),
      }).returning();
      link = `${config.webOrigin}/accept-invite?token=${token}`;
    }
    const existing = await db().select().from(membership).where(eq(membership.user_id, u!.id));
    if (existing.length) throw badRequest('This person is already a member');
    const id = uuidv7();
    await db().insert(membership).values({ id, tenant_id: c.tenantId!, user_id: u!.id, role_ids: b.roleIds, created_by: c.userId, updated_by: c.userId });
    await sendMail(email, 'You have been invited to Jahaaz',
      link ? `Set your password to join: ${link}\nThis link expires in 7 days.` : 'You were added to a new workspace. Sign in to switch to it.');
    // The link is returned outside production so local demos work without an inbox.
    return { id, version: 1, warnings: [], ...(config.production ? {} : { inviteLink: link }) };
  }

  @Patch('users/:membershipId') @Can('admin.users')
  async updateMember(@Param('membershipId') id: string, @Body() body: unknown) {
    const b = MemberUpdateSchema.parse(body);
    const c = ctx();
    const [m] = await db().select().from(membership).where(eq(membership.id, id));
    if (!m) throw notFound('Member');
    if (m.user_id === c.userId && (b.status === 'disabled' || b.roleIds)) throw badRequest('You cannot change your own access');
    const [r] = await db().update(membership).set({ ...b, role_ids: b.roleIds ?? m.role_ids, updated_by: c.userId, updated_at: new Date(), version: sql`${membership.version} + 1` })
      .where(eq(membership.id, id)).returning();
    return { id, version: r!.version, warnings: [] };
  }

  @Get('roles')
  roles() {
    return db().select().from(role).orderBy(role.name);
  }

  @Post('roles') @Can('admin.roles')
  async createRole(@Body() body: unknown) {
    const b = RoleSchema.parse(body);
    const c = ctx();
    const id = uuidv7();
    await db().insert(role).values({
      id, tenant_id: c.tenantId!, name: b.name, permissions: b.permissions, scope: b.scope, mfa_required: b.mfaRequired,
      created_by: c.userId, updated_by: c.userId,
    });
    return { id, version: 1, warnings: [] };
  }

  @Patch('roles/:id') @Can('admin.roles')
  async updateRole(@Param('id') id: string, @Body() body: unknown) {
    const b = RoleSchema.parse(body);
    const c = ctx();
    const [r] = await db().update(role).set({
      name: b.name, permissions: b.permissions, scope: b.scope, mfa_required: b.mfaRequired,
      updated_by: c.userId, updated_at: new Date(), version: sql`${role.version} + 1`,
    }).where(eq(role.id, id)).returning();
    if (!r) throw notFound('Role');
    return { id, version: r.version, warnings: [] };
  }

  @Get('jobs') @Can('admin.jobs')
  jobs() {
    return db().select().from(jobRun).orderBy(desc(jobRun.created_at)).limit(100);
  }

  @Get('dead-letters') @Can('admin.jobs')
  deadLetters() {
    return db().select().from(deadLetter).where(and(isNull(deadLetter.replayed_at), isNull(deadLetter.discarded_at))).orderBy(desc(deadLetter.created_at));
  }

  @Post('dead-letters/:id/replay') @Can('admin.jobs')
  async replay(@Param('id') id: string) {
    const [d] = await db().update(deadLetter).set({ replayed_at: new Date() }).where(and(eq(deadLetter.id, id), isNull(deadLetter.replayed_at))).returning();
    if (!d) throw notFound('Failed job');
    await enqueue(db(), d.queue as QueueName, d.job_name, { ...(d.payload as Record<string, unknown>), tenantId: d.tenant_id }, `replay:${id}`);
    return { ok: true };
  }

  @Post('dead-letters/:id/discard') @Can('admin.jobs')
  async discard(@Param('id') id: string) {
    const [d] = await db().update(deadLetter).set({ discarded_at: new Date() }).where(eq(deadLetter.id, id)).returning();
    if (!d) throw notFound('Failed job');
    return { ok: true };
  }
}
