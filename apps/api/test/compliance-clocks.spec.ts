import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { iecUpdateDue } from '@jahaaz/shared';
import { closeDb, sysDb } from '../src/db/client';
import { clock } from '../src/db/schema';
import { runInTenant, systemCtx } from '../src/core/context';
import { relayOutbox, runQueuedEvent } from '../src/jobs/consumers';
import { processNextJob } from '../src/jobs/queues';
import { MastersService } from '../src/modules/masters';
import { A_OWNER, getApp, tenantIdOf, userIdOf } from './helpers';

let A: string;
let owner: string;
beforeAll(async () => {
  A = await tenantIdOf('Demo Ceramica');
  owner = await userIdOf(A_OWNER);
});
afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

const asOwner = <T>(fn: () => Promise<T>) => runInTenant({ ...systemCtx(A, 'test'), actorType: 'user', userId: owner }, fn);
// Relay every batch: earlier test files can leave more than one batch of events in the outbox.
const drain = async () => { while (await relayOutbox() > 0) { while (await processNextJob('events', runQueuedEvent)) { /* drain */ } } };
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const dueDay = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

describe('compliance clocks', () => {
  it('IEC: annual update clock due 30 June, rolling to next year once updated in the window', async () => {
    const masters = new MastersService();
    const { id } = await asOwner(async () => {
      const entity = (await masters.list('legal_entity', {})).rows[0]!;
      return masters.create('exporter_licence', { legal_entity_id: entity.id, kind: 'IEC', number: 'IEC-TEST-0001' });
    });
    await drain();
    const iecClock = async () => (await sysDb().select().from(clock)
      .where(and(eq(clock.subject_id, id), eq(clock.subject_type, 'mdm.exporter_licence.iec_update'))))[0];
    expect(dueDay((await iecClock())!.due_at)).toBe(iecUpdateDue(null, today()));

    await asOwner(() => masters.update('exporter_licence', id, { annual_update_on: today(), version: 1 }));
    await drain();
    expect(dueDay((await iecClock())!.due_at)).toBe(iecUpdateDue(today(), today()));
  });
});
