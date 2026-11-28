import { sql } from 'drizzle-orm';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import nodemailer from 'nodemailer';
import { config } from '../config';
import { notification, outboxEvent } from '../db/schema';
import { ctx, db } from './context';
import { uuidv7 } from './util';

// ── Outbox (ARCHITECTURE §8): written in the same transaction as the change ──────────────
export interface OutboxInput {
  type: string;
  aggregateType: string;
  aggregateId: string;
  payload?: Record<string, unknown>;
}

export async function emit(e: OutboxInput) {
  const c = ctx();
  if (!c.tenantId) return; // platform (global) rows have no tenant subscribers
  await db().insert(outboxEvent).values({
    id: uuidv7(), tenant_id: c.tenantId, type: e.type, aggregate_type: e.aggregateType, aggregate_id: e.aggregateId,
    payload: e.payload ?? {}, actor_id: c.userId, request_id: c.requestId,
  });
}

// ── Search index: maintained in the same transaction as the write so ⌘K finds new records immediately ──
export async function indexSearch(d: {
  entityType: string; entityId: string; tenantId: string | null; title: string; subtitle?: string | null;
  text?: string; ownerId?: string | null; archived?: boolean;
}) {
  const body = [d.title, d.subtitle, d.text].filter(Boolean).join(' ');
  await db().execute(sql`
    insert into core.search_doc (tenant_id, entity_type, entity_id, title, subtitle, tsv, owner_id, archived)
    values (${d.tenantId}, ${d.entityType}, ${d.entityId}, ${d.title}, ${d.subtitle ?? null},
            to_tsvector('simple', ${body}), ${d.ownerId ?? null}, ${d.archived ?? false})
    on conflict (entity_type, entity_id) do update set
      title = excluded.title, subtitle = excluded.subtitle, tsv = excluded.tsv,
      owner_id = excluded.owner_id, archived = excluded.archived`);
}

// ── Notifications + mail ───────────────────────────────────────────────────────────
let transport: nodemailer.Transporter | undefined;
function mailer() {
  // No SMTP configured (local dev, D-43): build the message and keep it as an .eml file instead of sending.
  transport ??= config.smtpUrl ? nodemailer.createTransport(config.smtpUrl) : nodemailer.createTransport({ streamTransport: true, buffer: true });
  return transport;
}

export async function sendMail(to: string, subject: string, text: string) {
  const info = await mailer().sendMail({ from: config.mailFrom, to, subject, text });
  if (!config.smtpUrl) {
    const dir = join(config.dataDir, 'mail');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${uuidv7()}.eml`), info.message as Buffer, { flag: 'wx' });
  }
}

export async function notify(n: { userId: string; kind: string; title: string; body?: string; link?: string }) {
  await db().insert(notification).values({
    id: uuidv7(), tenant_id: ctx().tenantId!, user_id: n.userId, kind: n.kind, title: n.title, body: n.body, link: n.link,
  });
}
