import { and, eq, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { uuidv7 } from '../core/util';
import { sysDb, type Tx } from '../db/client';
import { backgroundJob, deadLetter, jobRun } from '../db/schema';

export type BackgroundJob = typeof backgroundJob.$inferSelect;
export type QueueName = BackgroundJob['queue'];
const MAX_ATTEMPTS = 5;

/** Commit the job together with its request or outbox event. */
export async function enqueue(tx: Tx, queue: QueueName, name: string, payload: Record<string, unknown> & { tenantId: string }, key: string) {
  await tx.insert(backgroundJob).values({
    id: uuidv7(), tenant_id: payload.tenantId, queue, job_name: name, payload, dedupe_key: key,
  }).onConflictDoNothing({ target: [backgroundJob.tenant_id, backgroundJob.queue, backgroundJob.dedupe_key] });
}

/** Keep the claim locked until it finishes. A disconnected worker leaves the job available for retry. */
export function processNextJob(queue: QueueName, handle: (job: BackgroundJob) => Promise<unknown>): Promise<boolean> {
  return sysDb().transaction(async (tx) => {
    const [job] = await tx.select().from(backgroundJob)
      .where(and(eq(backgroundJob.queue, queue), lte(backgroundJob.available_at, sql`now()`)))
      .orderBy(backgroundJob.available_at, backgroundJob.id).limit(1).for('update', { skipLocked: true });
    if (!job) return false;

    const claim = eq(backgroundJob.id, job.id);
    try {
      await handle(job);
    } catch (e) {
      const attempts = job.attempts + 1;
      if (attempts < MAX_ATTEMPTS) {
        const delayMs = 2000 * 2 ** (attempts - 1);
        await tx.update(backgroundJob).set({ attempts, available_at: sql`clock_timestamp() + ${delayMs} * interval '1 millisecond'` }).where(claim);
        return true;
      }
      const error = e instanceof Error ? e.message : String(e);
      await tx.insert(deadLetter).values({
        id: uuidv7(), tenant_id: job.tenant_id, queue, job_name: job.job_name, payload: job.payload, error, attempts,
      });
      const runId = z.uuid().safeParse(job.payload.runId);
      if (queue === 'jobs' && runId.success) {
        await tx.update(jobRun).set({ status: 'failed', error, finished_at: new Date() })
          .where(and(eq(jobRun.id, runId.data), eq(jobRun.tenant_id, job.tenant_id)));
      }
    }
    await tx.delete(backgroundJob).where(claim);
    return true;
  });
}
