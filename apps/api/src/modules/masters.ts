import { Body, Controller, Get, Injectable, Param, Post, Patch, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import {
  ArchiveSchema, MASTERS, masterSpec, recordSchema, type CustomFieldDef, type Field, type MasterKind, type MasterSpec,
} from '@jahaaz/shared';
import { customFieldDef, legal_entity, masterTables, type AnyTable } from '../db/schema';
import { can, ctx, db } from '../core/context';
import { badRequest, conflict, forbidden, notFound } from '../core/errors';
import { emit, indexSearch } from '../core/platform';
import { uuidv7 } from '../core/util';

export type Row = Record<string, unknown> & { id: string; tenant_id: string | null; version: number };

const SYSTEM = new Set(['id', 'tenant_id', 'owner_id', 'custom', 'archived_at', 'archive_reason', 'created_at', 'created_by', 'updated_at', 'updated_by', 'version']);

export function specOf(kind: string): MasterSpec & { kind: MasterKind } {
  const s = masterSpec(kind);
  if (!s) throw notFound('Master');
  return s as MasterSpec & { kind: MasterKind };
}
export const tableOf = (kind: string): AnyTable => masterTables[specOf(kind).kind];

function requirePerm(spec: MasterSpec, action: 'read' | 'write') {
  const c = ctx();
  if (c.permissions.has('*')) return;
  if (!c.permissions.has(`${spec.group}.${action}`)) throw forbidden();
}

function mask(v: unknown): unknown {
  if (typeof v !== 'string' || !v) return v;
  return `••••${v.slice(-4)}`;
}

@Injectable()
export class MastersService {
  async customDefs(kind: string): Promise<CustomFieldDef[]> {
    const defs = await db().select().from(customFieldDef)
      .where(and(eq(customFieldDef.entity_type, kind), isNull(customFieldDef.archived_at)));
    return defs.map((d) => ({ key: d.key, label: d.label, type: d.type as CustomFieldDef['type'], options: d.options, required: d.required }));
  }

  private scopeFilter(spec: MasterSpec, t: AnyTable): SQL | undefined {
    const c = ctx();
    return spec.ownable && c.scope === 'own' && !c.permissions.has('*') ? eq(t.owner_id, c.userId!) : undefined;
  }

  /** Masking and computed fields for responses (field-level security, ARCHITECTURE §6). */
  serialize(spec: MasterSpec, r: Row): Row {
    const out: Row = { ...r, is_global: r.tenant_id === null };
    if (!can('bank.view_full') && !can('*')) for (const f of spec.fields) if (f.masked) out[f.key] = mask(r[f.key]);
    return out;
  }

  /** Adds `_refs: { field: title }` for ref columns, one query per target master. */
  async expandRefs(spec: MasterSpec, rows: Row[]) {
    const refs = spec.fields.filter((f): f is Field & { ref: string } => f.type === 'ref' && !!f.ref);
    const titles = new Map<string, string>();
    for (const f of refs) {
      const ids = [...new Set(rows.map((r) => r[f.key]).filter(Boolean) as string[])];
      if (!ids.length) continue;
      const target = specOf(f.ref);
      const t = tableOf(f.ref);
      const found = await db().select({ id: t.id, title: t[target.title] }).from(t).where(inArray(t.id, ids));
      for (const x of found) titles.set(x.id as string, String(x.title));
    }
    return rows.map((r) => ({
      ...r,
      _refs: Object.fromEntries(refs.map((f) => [f.key, r[f.key] ? titles.get(r[f.key] as string) ?? null : null])),
    }));
  }

  async list(kind: string, q: Record<string, string | undefined>) {
    const spec = specOf(kind);
    requirePerm(spec, 'read');
    const t = tableOf(kind);
    const where: (SQL | undefined)[] = [q.archived === '1' ? isNotNull(t.archived_at) : isNull(t.archived_at), this.scopeFilter(spec, t)];
    if (q.q) {
      const like = `%${q.q.replace(/[%_]/g, '\\$&')}%`;
      where.push(or(ilike(sql`${t[spec.title]}::text`, like), spec.subtitle ? ilike(sql`${t[spec.subtitle]}::text`, like) : undefined));
    }
    for (const [k, v] of Object.entries(q)) {
      const key = k.startsWith('f.') ? k.slice(2) : null;
      if (key && v !== undefined && spec.fields.some((f) => f.key === key)) where.push(eq(t[key], v));
    }
    const page = Math.max(1, Number(q.page ?? 1));
    const pageSize = Math.min(500, Math.max(1, Number(q.pageSize ?? 50)));
    const sortKey = q.sort && (spec.fields.some((f) => f.key === q.sort) || q.sort === 'updated_at') ? q.sort : spec.title;
    const order = q.order === 'desc' ? desc(t[sortKey]) : asc(t[sortKey]);
    const cond = and(...where);
    const [rows, [{ n }]] = await Promise.all([
      db().select().from(t).where(cond).orderBy(order, asc(t.id)).limit(pageSize).offset((page - 1) * pageSize),
      db().select({ n: count() }).from(t).where(cond),
    ]);
    const withRefs = await this.expandRefs(spec, rows as Row[]);
    return { rows: withRefs.map((r) => this.serialize(spec, r)), total: Number(n), page, pageSize };
  }

  async get(kind: string, id: string) {
    const spec = specOf(kind);
    requirePerm(spec, 'read');
    const t = tableOf(kind);
    const [r] = await db().select().from(t).where(and(eq(t.id, id), this.scopeFilter(spec, t)));
    if (!r) throw notFound(spec.label);
    const [withRefs] = await this.expandRefs(spec, [r as Row]);
    return this.serialize(spec, withRefs!);
  }

  private async validateRules(kind: string, data: Record<string, unknown>) {
    // GSTIN characters 3–12 are the PAN of the registered entity (EximOS A1).
    if (kind === 'gst_registration' && data.gstin && data.legal_entity_id) {
      const [e] = await db().select({ pan: legal_entity.pan }).from(legal_entity).where(eq(legal_entity.id, data.legal_entity_id as string));
      if (e && String(data.gstin).slice(2, 12) !== e.pan) throw badRequest('GSTIN does not match the entity PAN', { gstin: 'Characters 3–12 must equal the PAN' });
    }
  }

  private async afterWrite(spec: MasterSpec, r: Row, action: 'created' | 'updated' | 'archived' | 'restored') {
    await indexSearch({
      entityType: spec.kind, entityId: r.id, tenantId: r.tenant_id, title: String(r[spec.title] ?? ''),
      subtitle: spec.subtitle ? (r[spec.subtitle] as string | null) : null,
      ownerId: (r.owner_id as string | undefined) ?? null, archived: !!r.archived_at,
    });
    await emit({ type: `mdm.${spec.kind}.${action}`, aggregateType: `${spec.schema}.${spec.table}`, aggregateId: r.id, payload: { kind: spec.kind } });
  }

  async create(kind: string, body: unknown) {
    const spec = specOf(kind);
    requirePerm(spec, 'write');
    const c = ctx();
    const data = recordSchema(spec, 'create', await this.customDefs(kind)).parse(body) as Record<string, unknown>;
    await this.validateRules(kind, data);
    const tenantId = c.tenantId ?? null;
    if (!tenantId && !(spec.global && c.actorType === 'system')) throw forbidden();
    const values = { ...data, custom: data.custom ?? {}, id: uuidv7(), tenant_id: tenantId, created_by: c.userId, updated_by: c.userId };
    if (spec.ownable) Object.assign(values, { owner_id: c.userId ?? null });
    const [r] = await db().insert(tableOf(kind)).values(values).returning();
    await this.afterWrite(spec, r as Row, 'created');
    return { id: (r as Row).id, version: (r as Row).version, warnings: [] as string[] };
  }

  async update(kind: string, id: string, body: unknown) {
    const spec = specOf(kind);
    requirePerm(spec, 'write');
    const c = ctx();
    const t = tableOf(kind);
    const parsed = recordSchema(spec, 'update', await this.customDefs(kind)).parse(body) as Record<string, unknown> & { version: number };
    const { version, ...patch } = parsed;
    // Only keys actually sent are changed.
    const sent = new Set(Object.keys(body as object));
    const warnings: string[] = [];
    const changes: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (!sent.has(k) || SYSTEM.has(k) && k !== 'custom') continue;
      const f = spec.fields.find((x) => x.key === k);
      if (f?.masked && !can('bank.view_full') && !can('*')) {
        warnings.push(`${f.label} was not changed: you cannot edit masked fields`);
        continue;
      }
      changes[k] = v;
    }
    const [current] = await db().select().from(t).where(and(eq(t.id, id), this.scopeFilter(spec, t)));
    if (!current) throw notFound(spec.label);
    if (current.tenant_id === null) throw forbidden('Platform reference data cannot be edited. Add your own record instead.');
    await this.validateRules(kind, { ...current, ...changes });
    const [r] = await db().update(t)
      .set({ ...changes, updated_by: c.userId, updated_at: new Date(), version: sql`${t.version} + 1` })
      .where(and(eq(t.id, id), eq(t.version, version)))
      .returning();
    if (!r) throw conflict('Someone else changed this record. Reload to see their changes.');
    await this.afterWrite(spec, r as Row, 'updated');
    return { id, version: (r as Row).version, warnings };
  }

  async setArchived(kind: string, id: string, archived: boolean, body: unknown) {
    const spec = specOf(kind);
    requirePerm(spec, 'write');
    const t = tableOf(kind);
    const reason = archived ? ArchiveSchema.parse(body).reason : null;
    const [r] = await db().update(t)
      .set({ archived_at: archived ? new Date() : null, archive_reason: reason, updated_by: ctx().userId, updated_at: new Date(), version: sql`${t.version} + 1` })
      .where(and(eq(t.id, id), this.scopeFilter(spec, t)))
      .returning();
    if (!r) throw notFound(spec.label);
    await this.afterWrite(spec, r as Row, archived ? 'archived' : 'restored');
    return { id, version: (r as Row).version, warnings: [] };
  }

  async csv(kind: string, q: Record<string, string | undefined>) {
    if (!can('export.csv') && !can('*')) throw forbidden();
    const spec = specOf(kind);
    const { rows } = await this.list(kind, { ...q, page: '1', pageSize: '500' });
    const cols = spec.fields;
    const cell = (v: unknown) => {
      const s = v == null ? '' : Array.isArray(v) ? v.join('; ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
      // Prefix formula-like values so spreadsheets don't execute them.
      const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
      return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const lines = [cols.map((f) => cell(f.label)).join(',')];
    for (const r of rows as (Row & { _refs: Record<string, string | null> })[]) {
      lines.push(cols.map((f) => cell(f.type === 'ref' ? r._refs[f.key] : r[f.key])).join(','));
    }
    return lines.join('\n');
  }
}

@Controller('v1/masters')
export class MastersController {
  constructor(private s: MastersService) {}

  @Get(':kind')
  list(@Param('kind') kind: string, @Query() q: Record<string, string>) {
    return this.s.list(kind, q);
  }

  @Get(':kind/export.csv')
  async export(@Param('kind') kind: string, @Query() q: Record<string, string>, @Res({ passthrough: true }) res: Response) {
    const body = await this.s.csv(kind, q);
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="${kind}.csv"`);
    return body;
  }

  @Get(':kind/:id')
  get(@Param('kind') kind: string, @Param('id') id: string) {
    return this.s.get(kind, id);
  }

  @Post(':kind')
  create(@Param('kind') kind: string, @Body() body: unknown) {
    return this.s.create(kind, body);
  }

  @Patch(':kind/:id')
  update(@Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.update(kind, id, body);
  }

  @Post(':kind/:id/archive')
  archive(@Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.s.setArchived(kind, id, true, body);
  }

  @Post(':kind/:id/restore')
  restore(@Param('kind') kind: string, @Param('id') id: string) {
    return this.s.setArchived(kind, id, false, {});
  }
}

export const MASTER_LIST = MASTERS;
