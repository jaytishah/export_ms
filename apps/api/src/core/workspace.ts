import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req as R, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { and, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CommentSchema, CustomFieldSchema, GROUP_LABELS, MASTER_KINDS, SavedViewSchema, SettingsSchema, masterSpec, type MasterGroup } from '@jahaaz/shared';
import {
  attachment, auditLog, clock, comment, customFieldDef, file, notification, savedView, searchDoc, tenant, user,
} from '../db/schema';
import { config } from '../config';
import { can, ctx, db, runInTenant } from './context';
import { badRequest, forbidden, notFound } from './errors';
import { Can, NoTx, type Req } from './http';
import { emit, notify } from './platform';
import { readFile, signedUrl, storeFile, verifyDownload } from './files';
import { uuidv7 } from './util';

const Subject = z.object({ subjectType: z.string().min(1).max(60), subjectId: z.uuid() });
const groupOf = (entityType: string) => masterSpec(entityType)?.group;
const canRead = (entityType: string) => {
  const g = groupOf(entityType);
  return can('*') || (g ? can(`${g}.read`) : true);
};

@Controller('v1/search')
export class SearchController {
  /** Permission-aware global search for the ⌘K palette. */
  @Get()
  async search(@Query('q') q = '') {
    const term = q.trim();
    if (term.length < 2) return { results: [] };
    const groups = (Object.keys(GROUP_LABELS) as MasterGroup[]).filter((g) => can('*') || can(`${g}.read`));
    const kinds = MASTER_KINDS.filter((k) => groups.includes(masterSpec(k)!.group));
    if (!kinds.length) return { results: [] };
    const c = ctx();
    const ownKinds = kinds.filter((k) => masterSpec(k)!.ownable);
    const prefix = term.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean).map((w) => `${w}:*`).join(' & ');
    const rows = await db().select({
      entityType: searchDoc.entity_type, entityId: searchDoc.entity_id, title: searchDoc.title, subtitle: searchDoc.subtitle,
    }).from(searchDoc).where(and(
      eq(searchDoc.archived, false),
      inArray(searchDoc.entity_type, kinds),
      prefix ? or(sql`${searchDoc.tsv} @@ to_tsquery('simple', ${prefix})`, sql`${searchDoc.title} % ${term}`) : sql`${searchDoc.title} % ${term}`,
      c.scope === 'own' && ownKinds.length
        ? or(sql`${searchDoc.entity_type} not in ${ownKinds}`, eq(searchDoc.owner_id, c.userId!))
        : undefined,
    // Ties go to the newest record: entity ids are UUIDv7, so they sort by creation time.
    )).orderBy(sql`similarity(${searchDoc.title}, ${term}) desc`, desc(searchDoc.entity_id)).limit(20);
    return { results: rows };
  }
}

@Controller('v1/audit')
export class AuditController {
  /** Record timeline: before/after for one entity. */
  @Get('record')
  async record(@Query('entity') entity: string, @Query('id') id: string) {
    const kind = entity?.split('.')[1] ?? '';
    if (/^(sales|ord|lgx|doc)\./.test(entity ?? '') && !can('audit.read')) throw forbidden();
    if (!canRead(kind)) throw forbidden();
    const { subjectId } = Subject.parse({ subjectType: entity, subjectId: id });
    return db().select({
      id: auditLog.id, action: auditLog.action, before: auditLog.before, after: auditLog.after, at: auditLog.at,
      actorType: auditLog.actor_type, actorName: user.name,
    }).from(auditLog).leftJoin(user, eq(user.id, auditLog.actor_id))
      .where(and(eq(auditLog.entity, entity), eq(auditLog.entity_id, subjectId)))
      .orderBy(desc(auditLog.id)).limit(200);
  }

  /** Tenant-wide audit log. */
  @Get() @Can('audit.read')
  async all(@Query('entity') entity?: string, @Query('before') before?: string) {
    return db().select({
      id: auditLog.id, entity: auditLog.entity, entityId: auditLog.entity_id, action: auditLog.action,
      before: auditLog.before, after: auditLog.after, at: auditLog.at, actorType: auditLog.actor_type, actorName: user.name,
    }).from(auditLog).leftJoin(user, eq(user.id, auditLog.actor_id))
      .where(and(entity ? eq(auditLog.entity, entity) : undefined, before ? sql`${auditLog.id} < ${Number(before)}` : undefined))
      .orderBy(desc(auditLog.id)).limit(100);
  }
}

@Controller('v1/comments')
export class CommentsController {
  @Get()
  list(@Query() q: Record<string, string>) {
    const s = Subject.parse(q);
    if (!canRead(s.subjectType.split('.')[1] ?? s.subjectType)) throw forbidden();
    return db().select({ id: comment.id, body: comment.body, createdAt: comment.created_at, author: user.name, mentions: comment.mentions })
      .from(comment).leftJoin(user, eq(user.id, comment.created_by))
      .where(and(eq(comment.subject_type, s.subjectType), eq(comment.subject_id, s.subjectId)))
      .orderBy(comment.created_at);
  }

  @Post()
  async create(@Body() body: unknown) {
    const b = CommentSchema.parse(body);
    const c = ctx();
    const id = uuidv7();
    await db().insert(comment).values({
      id, tenant_id: c.tenantId!, subject_type: b.subjectType, subject_id: b.subjectId, body: b.body,
      mentions: b.mentions, created_by: c.userId, updated_by: c.userId,
    });
    const kind = b.subjectType.split('.')[1] ?? b.subjectType;
    // Mentions notify only users who are members of this tenant (user RLS enforces it).
    const members = b.mentions.length ? await db().select({ id: user.id }).from(user).where(inArray(user.id, b.mentions)) : [];
    for (const m of members) {
      if (m.id !== c.userId) await notify({ userId: m.id, kind: 'mention', title: 'You were mentioned', body: b.body.slice(0, 200), link: `/masters/${kind}/${b.subjectId}` });
    }
    await emit({ type: 'core.comment.created', aggregateType: 'core.comment', aggregateId: id });
    return { id, version: 1, warnings: [] };
  }
}

@Controller('v1/files')
export class FilesController {
  @Post() @UseInterceptors(FileInterceptor('file', { limits: { fileSize: config.upload.maxBytes } }))
  async upload(@UploadedFile() f: Express.Multer.File | undefined, @Body() body: Record<string, string>) {
    if (!f) throw badRequest('Choose a file to upload');
    const row = await storeFile(f.buffer, f.originalname);
    if (body.subjectType && body.subjectId) {
      const s = Subject.parse(body);
      const c = ctx();
      await db().insert(attachment).values({
        id: uuidv7(), tenant_id: c.tenantId!, file_id: row.id, subject_type: s.subjectType, subject_id: s.subjectId,
        created_by: c.userId, updated_by: c.userId,
      });
    }
    return { id: row.id, filename: row.filename, mime: row.mime, size: row.size };
  }

  @Get(':id/url')
  async url(@Param('id') id: string) {
    const [f] = await db().select().from(file).where(eq(file.id, id));
    if (!f) throw notFound('File');
    return { url: await signedUrl(f.storage_key, f.id, f.filename) };
  }

  /** Local-storage download: needs the signed, expiring link AND a session in the file's tenant (RLS lookup). */
  @Get(':id/download')
  async download(@Param('id') id: string, @Query('exp') exp: unknown, @Query('sig') sig: unknown, @Res({ passthrough: true }) res: Response) {
    if (config.storage !== 'local') throw notFound('File');
    if (typeof exp !== 'string' || typeof sig !== 'string' || !verifyDownload(id, Number(exp), sig)) {
      throw forbidden('This download link has expired. Open the file again.');
    }
    const [f] = await db().select().from(file).where(eq(file.id, id));
    if (!f) throw notFound('File');
    const body = await readFile(f.storage_key);
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    return new StreamableFile(body, { type: f.mime, disposition: `attachment; filename="${f.filename}"` });
  }
}

@Controller('v1/attachments')
export class AttachmentsController {
  @Get()
  list(@Query() q: Record<string, string>) {
    const s = Subject.parse(q);
    return db().select({
      id: attachment.id, fileId: file.id, filename: file.filename, mime: file.mime, size: file.size, createdAt: attachment.created_at, by: user.name,
    }).from(attachment).innerJoin(file, eq(file.id, attachment.file_id)).leftJoin(user, eq(user.id, attachment.created_by))
      .where(and(eq(attachment.subject_type, s.subjectType), eq(attachment.subject_id, s.subjectId), isNull(attachment.archived_at)))
      .orderBy(desc(attachment.created_at));
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    const [a] = await db().update(attachment).set({ archived_at: new Date(), updated_by: ctx().userId, version: sql`${attachment.version} + 1` })
      .where(eq(attachment.id, id)).returning();
    if (!a) throw notFound('Attachment');
    return { id, version: a.version, warnings: [] };
  }
}

@Controller('v1/notifications')
export class NotificationsController {
  @Get()
  list() {
    const c = ctx();
    return db().select().from(notification).where(eq(notification.user_id, c.userId!)).orderBy(desc(notification.created_at)).limit(50);
  }

  @Post('read')
  async markRead(@Body() body: unknown) {
    const { ids } = z.object({ ids: z.array(z.uuid()).max(200).optional() }).parse(body ?? {});
    const c = ctx();
    await db().update(notification).set({ read_at: new Date() })
      .where(and(eq(notification.user_id, c.userId!), isNull(notification.read_at), ids ? inArray(notification.id, ids) : undefined));
    return { ok: true };
  }

  /** Server-Sent Events (D-23). ponytail: polls every 5 s per connection; switch to Redis pub/sub at scale. */
  @Get('stream') @NoTx()
  stream(@R() req: Req, @Res() res: Response) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    let since = new Date();
    const tick = async () => {
      try {
        const rows = await runInTenant(req.ctx, () =>
          db().select().from(notification).where(and(eq(notification.user_id, req.ctx.userId!), gt(notification.created_at, since))));
        for (const n of rows) {
          res.write(`data: ${JSON.stringify(n)}\n\n`);
          if (n.created_at > since) since = n.created_at;
        }
        res.write(': ping\n\n');
      } catch {
        /* keep the stream alive; next tick retries */
      }
    };
    const t = setInterval(tick, 5000);
    req.on('close', () => clearInterval(t));
  }
}

@Controller('v1/custom-fields')
export class CustomFieldsController {
  @Get()
  list(@Query('entity') entity: string) {
    return db().select().from(customFieldDef).where(and(eq(customFieldDef.entity_type, entity), isNull(customFieldDef.archived_at))).orderBy(customFieldDef.created_at);
  }

  @Post() @Can('custom_fields.manage')
  async create(@Body() body: unknown) {
    const b = CustomFieldSchema.parse(body);
    if (!masterSpec(b.entityType)) throw badRequest('Unknown record type');
    if (b.type === 'select' && !b.options?.length) throw badRequest('Add at least one option', { options: 'Required for select fields' });
    const c = ctx();
    const id = uuidv7();
    await db().insert(customFieldDef).values({
      id, tenant_id: c.tenantId!, entity_type: b.entityType, key: b.key, label: b.label, type: b.type,
      options: b.options ?? null, required: b.required, created_by: c.userId, updated_by: c.userId,
    });
    return { id, version: 1, warnings: [] };
  }

  @Delete(':id') @Can('custom_fields.manage')
  async archive(@Param('id') id: string) {
    const [r] = await db().update(customFieldDef).set({ archived_at: new Date(), version: sql`${customFieldDef.version} + 1` }).where(eq(customFieldDef.id, id)).returning();
    if (!r) throw notFound('Custom field');
    return { id, version: r.version, warnings: [] };
  }
}

@Controller('v1/saved-views')
export class SavedViewsController {
  @Get()
  list(@Query('entity') entity: string) {
    const c = ctx();
    return db().select().from(savedView)
      .where(and(eq(savedView.entity_type, entity), or(eq(savedView.owner_id, c.userId!), eq(savedView.is_shared, true))))
      .orderBy(savedView.name);
  }

  @Post()
  async create(@Body() body: unknown) {
    const b = SavedViewSchema.parse(body);
    const c = ctx();
    const id = uuidv7();
    await db().insert(savedView).values({
      id, tenant_id: c.tenantId!, owner_id: c.userId!, entity_type: b.entityType, name: b.name, state: b.state,
      is_shared: b.isShared, created_by: c.userId, updated_by: c.userId,
    });
    return { id, version: 1, warnings: [] };
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    const r = await db().delete(savedView).where(and(eq(savedView.id, id), eq(savedView.owner_id, ctx().userId!))).returning();
    if (!r.length) throw notFound('Saved view');
    return { ok: true };
  }
}

@Controller('v1/settings')
export class SettingsController {
  @Get()
  async get() {
    const [t] = await db().select({ name: tenant.name, settings: tenant.settings, version: tenant.version }).from(tenant).where(eq(tenant.id, ctx().tenantId!));
    return t;
  }

  @Patch() @Can('admin.settings')
  async update(@Body() body: unknown) {
    const b = z.object({ name: z.string().trim().min(2).max(120).optional(), settings: SettingsSchema.optional(), version: z.number().int() }).parse(body);
    const c = ctx();
    const [t] = await db().update(tenant).set({
      ...(b.name ? { name: b.name } : {}), ...(b.settings ? { settings: b.settings } : {}),
      updated_by: c.userId, updated_at: new Date(), version: sql`${tenant.version} + 1`,
    }).where(and(eq(tenant.id, c.tenantId!), eq(tenant.version, b.version))).returning({ version: tenant.version });
    if (!t) throw badRequest('Settings changed elsewhere. Reload and try again.');
    return { id: c.tenantId, version: t.version, warnings: [] };
  }
}

@Controller('v1/clocks')
export class ClocksController {
  /** Open deadlines, most urgent first (Compliance Radar lands in Stage 4). */
  @Get()
  list() {
    return db().select().from(clock)
      .where(inArray(clock.status, ['running', 'warning', 'critical', 'breached']))
      .orderBy(clock.due_at).limit(100);
  }
}
