import { Body, Controller, Get, Injectable, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { and, asc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { masterSpec, recordSchema, type MasterSpec } from '@jahaaz/shared';
import { config } from '../config';
import { importJob, importRow, jobRun } from '../db/schema';
import { can, ctx, db, runInTenant, systemCtx } from '../core/context';
import { badRequest, forbidden, notFound } from '../core/errors';
import { storeFile } from '../core/files';
import { uuidv7 } from '../core/util';
import { enqueue, type BackgroundJob } from '../jobs/queues';
import { MastersService, specOf, tableOf, type Row } from './masters';

const MAX_ROWS = 5000;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export async function parseTable(buf: Buffer, mime: string): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  if (mime === 'text/csv' || mime === 'text/plain') {
    const out = Papa.parse<Record<string, string>>(buf.toString('utf8').replace(/^﻿/, ''), { header: true, skipEmptyLines: 'greedy' });
    return { headers: (out.meta.fields ?? []).map((h) => h.trim()), rows: out.data };
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
  const ws = wb.worksheets[0];
  if (!ws) throw badRequest('The workbook has no sheets');
  const headers: string[] = [];
  ws.getRow(1).eachCell((c, i) => (headers[i - 1] = String(c.text).trim()));
  const rows: Record<string, string>[] = [];
  ws.eachRow((r, n) => {
    if (n === 1) return;
    const o: Record<string, string> = {};
    headers.forEach((h, i) => (o[h] = String(r.getCell(i + 1).text ?? '').trim()));
    if (Object.values(o).some(Boolean)) rows.push(o);
  });
  return { headers, rows };
}

/** Header → field key by key or label, case and punctuation insensitive. */
export function autoMap(spec: MasterSpec, headers: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const h of headers) {
    const f = spec.fields.find((x) => norm(x.key) === norm(h) || norm(x.label) === norm(h));
    if (f) map[h] = f.key;
  }
  return map;
}

@Injectable()
export class ImportService {
  constructor(private masters: MastersService) {}

  private requireImport(spec: MasterSpec) {
    if (!can('*') && !(can('imports.run') && can(`${spec.group}.write`))) throw forbidden();
  }

  async create(entityType: string, f: Express.Multer.File) {
    const spec = specOf(entityType);
    this.requireImport(spec);
    const stored = await storeFile(f.buffer, f.originalname);
    const { headers, rows } = await parseTable(f.buffer, stored.mime);
    if (!headers.length) throw badRequest('No header row found');
    if (rows.length > MAX_ROWS) throw badRequest(`At most ${MAX_ROWS} rows per import`);
    const c = ctx();
    const id = uuidv7();
    await db().insert(importJob).values({
      id, tenant_id: c.tenantId!, entity_type: spec.kind, file_id: stored.id, status: 'mapping', headers,
      mapping: autoMap(spec, headers), counts: { rows: rows.length }, created_by: c.userId, updated_by: c.userId,
    });
    for (let i = 0; i < rows.length; i += 500) {
      await db().insert(importRow).values(rows.slice(i, i + 500).map((raw, j) => ({
        id: uuidv7(), tenant_id: c.tenantId!, job_id: id, row_no: i + j + 2, raw,
      })));
    }
    return this.get(id);
  }

  async get(id: string, lock = false) {
    const query = db().select().from(importJob).where(eq(importJob.id, id));
    const [j] = await (lock ? query.for('update') : query);
    if (!j) throw notFound('Import');
    return j;
  }

  /** Resolve a ref cell: a UUID, or the target's title / first unique field (tenant or global rows). */
  private async resolveRef(targetKind: string, value: string): Promise<string | null> {
    if (/^[0-9a-f-]{36}$/i.test(value)) return value;
    const target = specOf(targetKind);
    const t = tableOf(targetKind);
    const keyField = target.unique?.[0]?.length === 1 ? target.unique[0][0]! : target.title;
    const rows = await db().select({ id: t.id }).from(t)
      .where(and(isNull(t.archived_at), or(ilike(sql`${t[keyField]}::text`, value), ilike(sql`${t[target.title]}::text`, value))))
      .orderBy(sql`${t.tenant_id} is null`).limit(2);
    return rows.length ? (rows[0]!.id as string) : null;
  }

  /** Validate every row against the mapping and classify it create / update / reject. */
  async preview(id: string, mapping: Record<string, string>) {
    const j = await this.get(id, true);
    const spec = specOf(j.entity_type);
    this.requireImport(spec);
    if (!['mapping', 'preview'].includes(j.status)) throw badRequest('This import has already been committed');
    for (const k of Object.values(mapping)) if (!spec.fields.some((f) => f.key === k)) throw badRequest(`Unknown field ${k}`);
    const schema = recordSchema(spec, 'create', await this.masters.customDefs(spec.kind));
    const matchKey = spec.unique?.[0];
    const t = tableOf(spec.kind);
    const rows = await db().select().from(importRow).where(eq(importRow.job_id, id)).orderBy(asc(importRow.row_no));
    const counts = { rows: rows.length, create: 0, update: 0, reject: 0 };
    for (const r of rows) {
      const raw = r.raw as Record<string, string>;
      const input: Record<string, unknown> = {};
      const errors: Record<string, string> = {};
      for (const [h, key] of Object.entries(mapping)) {
        const f = spec.fields.find((x) => x.key === key)!;
        let v: unknown = raw[h] ?? '';
        if (v === '') { input[key] = ''; continue; }
        if (f.type === 'ref') {
          v = await this.resolveRef(f.ref!, String(v));
          if (!v) errors[key] = `No ${specOf(f.ref!).label.toLowerCase()} matches "${raw[h]}"`;
        } else if (f.type === 'bool') v = /^(y|yes|true|1)$/i.test(String(v));
        else if (f.type === 'tags') v = String(v).split(/[;,]/).map((s) => s.trim()).filter(Boolean);
        else if (f.type === 'json') try { v = JSON.parse(String(v)); } catch { errors[key] = 'Not valid JSON'; }
        input[key] = v;
      }
      const parsed = schema.safeParse(input);
      if (!parsed.success) for (const i of parsed.error.issues) errors[i.path.join('.')] ??= i.message;
      let action: 'create' | 'update' | 'reject' = Object.keys(errors).length ? 'reject' : 'create';
      let entityId: string | null = null;
      if (action === 'create' && matchKey && parsed.success) {
        const data = parsed.data as Record<string, unknown>;
        const [existing] = await db().select({ id: t.id }).from(t)
          .where(and(eq(t.tenant_id, ctx().tenantId!), ...matchKey.map((k) => eq(t[k], data[k] as string))));
        if (existing) [action, entityId] = ['update', existing.id as string];
      }
      counts[action]++;
      await db().update(importRow).set({ data: parsed.success ? parsed.data : null, errors, action, entity_id: entityId, status: 'pending' }).where(eq(importRow.id, r.id));
    }
    await db().update(importJob).set({ mapping, counts, status: 'preview', updated_at: new Date(), version: sql`${importJob.version} + 1` }).where(eq(importJob.id, id));
    return this.get(id);
  }

  /** Queue commit or rollback as a background job with progress (job_run). */
  async queue(id: string, kind: 'import.commit' | 'import.rollback') {
    const j = await this.get(id, true);
    this.requireImport(specOf(j.entity_type));
    const need = kind === 'import.commit' ? 'preview' : 'committed';
    if (j.status !== need) throw badRequest(kind === 'import.commit' ? 'Preview the import before committing' : 'Only committed imports can be rolled back');
    const c = ctx();
    const runId = uuidv7();
    await db().insert(jobRun).values({ id: runId, tenant_id: c.tenantId!, kind, created_by: c.userId, total: Number((j.counts as { rows: number }).rows) });
    await db().update(importJob).set({ status: kind === 'import.commit' ? 'committing' : 'rolling_back', job_run_id: runId }).where(eq(importJob.id, id));
    await enqueue(db(), 'jobs', kind, { tenantId: c.tenantId!, userId: c.userId!, importId: id, runId }, `${kind}:${runId}`);
    return { id, jobRunId: runId };
  }

  runQueued(job: BackgroundJob) {
    const { userId, importId, runId } = z.object({ userId: z.uuid(), importId: z.uuid(), runId: z.uuid() }).parse(job.payload);
    if (job.job_name === 'import.commit') return this.runCommit(job.tenant_id, userId, importId, runId);
    if (job.job_name === 'import.rollback') return this.runRollback(job.tenant_id, userId, importId, runId);
    throw new Error(`Unknown job ${job.job_name}`);
  }

  /** Worker side. Each row commits in its own transaction; re-running skips finished rows. */
  async runCommit(tenantId: string, userId: string, importId: string, runId: string) {
    const ctxFor = () => ({ ...systemCtx(tenantId, `import:${importId}`), actorType: 'user' as const, userId });
    const job = await runInTenant(ctxFor(), () => this.get(importId));
    if (job.status !== 'committing' || job.job_run_id !== runId) return;
    const rows = await runInTenant(ctxFor(), () =>
      db().select().from(importRow).where(and(eq(importRow.job_id, importId), eq(importRow.status, 'pending'))).orderBy(asc(importRow.row_no)));
    const t = tableOf(job.entity_type);
    const total = (job.counts as { rows: number }).rows;
    let done = total - rows.length;
    for (const r of rows) {
      await runInTenant(ctxFor(), async () => {
        if (r.action === 'reject') {
          await db().update(importRow).set({ status: 'skipped' }).where(eq(importRow.id, r.id));
          return;
        }
        try {
          if (r.action === 'create') {
            const res = await this.masters.create(job.entity_type, r.data);
            await db().update(importRow).set({ status: 'committed', entity_id: res.id, after_version: res.version }).where(eq(importRow.id, r.id));
          } else {
            const [before] = await db().select().from(t).where(eq(t.id, r.entity_id!));
            const res = await this.masters.update(job.entity_type, r.entity_id!, { ...(r.data as object), version: (before as Row).version });
            await db().update(importRow).set({ status: 'committed', before, after_version: res.version }).where(eq(importRow.id, r.id));
          }
        } catch (e) {
          await db().update(importRow).set({ status: 'failed', errors: { _: (e as Error).message } }).where(eq(importRow.id, r.id));
        }
      });
      if (++done % 50 === 0) await runInTenant(ctxFor(), () => db().update(jobRun).set({ progress: done, status: 'running' }).where(eq(jobRun.id, runId)));
    }
    await runInTenant(ctxFor(), async () => {
      const stats = await db().select({ status: importRow.status, n: sql<number>`count(*)::int` }).from(importRow).where(eq(importRow.job_id, importId)).groupBy(importRow.status);
      const result = Object.fromEntries(stats.map((s) => [s.status, s.n]));
      await db().update(importJob).set({ status: 'committed', counts: { ...(job.counts as object), result } }).where(eq(importJob.id, importId));
      await db().update(jobRun).set({ status: 'done', progress: total, result, error: null, finished_at: new Date() }).where(eq(jobRun.id, runId));
    });
  }

  /**
   * Rollback: delete rows this import created that nobody changed since;
   * restore rows it updated if unchanged since. Changed rows are reported, never overwritten.
   */
  async runRollback(tenantId: string, userId: string, importId: string, runId: string) {
    const ctxFor = () => ({ ...systemCtx(tenantId, `rollback:${importId}`), actorType: 'user' as const, userId });
    const job = await runInTenant(ctxFor(), () => this.get(importId));
    if (job.status !== 'rolling_back' || job.job_run_id !== runId) return;
    const t = tableOf(job.entity_type);
    const rows = await runInTenant(ctxFor(), () =>
      db().select().from(importRow).where(and(eq(importRow.job_id, importId), eq(importRow.status, 'committed'))));
    for (const r of rows) {
      await runInTenant(ctxFor(), async () => {
        const [cur] = await db().select().from(t).where(eq(t.id, r.entity_id!)).for('update');
        if (!cur || (cur as Row).version !== r.after_version) {
          await db().update(importRow).set({ status: 'kept', errors: { rollback: 'changed' } }).where(eq(importRow.id, r.id));
          return;
        }
        try {
          await db().transaction(async (sp) => {
            if (r.action === 'create') await sp.delete(t).where(eq(t.id, r.entity_id!));
            else {
              // Restore only what an import can change: spec fields and custom fields.
              const before = r.before as Row;
              const spec = specOf(job.entity_type);
              const prev = Object.fromEntries([...spec.fields.map((f) => f.key), 'custom'].map((k) => [k, before[k]]));
              await sp.update(t).set({ ...prev, updated_by: userId, updated_at: new Date(), version: sql`${t.version} + 1` }).where(eq(t.id, r.entity_id!));
            }
          });
          if (r.action === 'create') await db().execute(sql`delete from core.search_doc where entity_id = ${r.entity_id}`);
          await db().update(importRow).set({ status: 'reverted' }).where(eq(importRow.id, r.id));
        } catch {
          await db().update(importRow).set({ status: 'kept', errors: { rollback: 'in_use' } }).where(eq(importRow.id, r.id));
        }
      });
    }
    await runInTenant(ctxFor(), async () => {
      const [result] = await db().select({
        reverted: sql<number>`count(*) filter (where ${importRow.status} = 'reverted')::int`,
        kept_changed: sql<number>`count(*) filter (where ${importRow.errors}->>'rollback' = 'changed')::int`,
        kept_in_use: sql<number>`count(*) filter (where ${importRow.errors}->>'rollback' = 'in_use')::int`,
      }).from(importRow).where(eq(importRow.job_id, importId));
      await db().update(importJob).set({ status: 'rolled_back', counts: { ...(job.counts as object), rollback: result } }).where(eq(importJob.id, importId));
      await db().update(jobRun).set({ status: 'done', progress: result!.reverted + result!.kept_changed + result!.kept_in_use, result, error: null, finished_at: new Date() }).where(eq(jobRun.id, runId));
    });
  }
}

@Controller('v1/imports')
export class ImportsController {
  constructor(private s: ImportService) {}

  @Get()
  list() {
    return db().select().from(importJob).orderBy(sql`${importJob.created_at} desc`).limit(50);
  }

  @Post() @UseInterceptors(FileInterceptor('file', { limits: { fileSize: config.upload.maxBytes } }))
  create(@UploadedFile() f: Express.Multer.File | undefined, @Body('entityType') entityType: string) {
    if (!f) throw badRequest('Choose a CSV or XLSX file');
    if (!masterSpec(entityType)) throw badRequest('Choose what you are importing');
    return this.s.create(entityType, f);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.s.get(id);
  }

  @Get(':id/rows')
  rows(@Param('id') id: string, @Query('action') action?: string) {
    return db().select().from(importRow)
      .where(and(eq(importRow.job_id, id), action ? eq(importRow.action, action) : undefined))
      .orderBy(asc(importRow.row_no)).limit(500);
  }

  @Post(':id/preview')
  preview(@Param('id') id: string, @Body() body: unknown) {
    const { mapping } = z.object({ mapping: z.record(z.string(), z.string()) }).parse(body);
    return this.s.preview(id, mapping);
  }

  @Post(':id/commit')
  commit(@Param('id') id: string) {
    return this.s.queue(id, 'import.commit');
  }

  @Post(':id/rollback')
  rollback(@Param('id') id: string) {
    return this.s.queue(id, 'import.rollback');
  }
}

