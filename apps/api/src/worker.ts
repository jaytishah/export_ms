import 'reflect-metadata';
import { Worker, type Job } from 'bullmq';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app';
import { db, runInTenant, systemCtx } from './core/context';
import { deadLetter } from './db/schema';
import { metrics } from './core/metrics';
import { uuidv7 } from './core/util';
import { ImportService } from './modules/imports';
import { queue, redisConnection } from './jobs/queues';
import { relayOutbox, runConsumer, sweepClocks, type EventJob } from './jobs/consumers';

/** Final failure → dead_letter row (tenant-scoped) for review and replay in Admin → Jobs. */
async function toDeadLetter(job: Job | undefined, err: Error, queueName: string) {
  if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
  const tenantId = (job.data as { tenantId?: string }).tenantId;
  if (!tenantId) return metrics.log({ level: 'error', msg: 'job failed without tenant', job: job.name, err: err.message });
  await runInTenant(systemCtx(tenantId, `dlq:${job.id}`), () =>
    db().insert(deadLetter).values({
      id: uuidv7(), tenant_id: tenantId, queue: queueName, job_name: job.name, payload: job.data, error: err.message, attempts: job.attemptsMade,
    }));
}

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const imports = app.get(ImportService);
  const connection = redisConnection();

  const events = new Worker('events', (job) => runConsumer(job.name, job.data as EventJob), { connection, concurrency: 8 });
  const jobs = new Worker('jobs', async (job) => {
    const d = job.data as { tenantId: string; userId: string; importId: string; runId: string };
    if (job.name === 'import.commit') return imports.runCommit(d.tenantId, d.userId, d.importId, d.runId);
    if (job.name === 'import.rollback') return imports.runRollback(d.tenantId, d.userId, d.importId, d.runId);
    if (job.name === 'clocks.sweep') return sweepClocks();
    throw new Error(`Unknown job ${job.name}`);
  }, { connection, concurrency: 2 });

  events.on('failed', (job, err) => void toDeadLetter(job, err, 'events'));
  jobs.on('failed', (job, err) => void toDeadLetter(job, err, 'jobs'));

  await queue('jobs').upsertJobScheduler('clocks-sweep', { every: 60_000 }, { name: 'clocks.sweep', data: {} });

  // Outbox relay: poll every 500 ms; skip-locked claims make multiple workers safe.
  let stopped = false;
  const relay = async () => {
    while (!stopped) {
      try {
        const n = await relayOutbox();
        if (!n) await new Promise((r) => setTimeout(r, 500));
      } catch (e) {
        metrics.log({ level: 'error', msg: 'outbox relay', err: (e as Error).message });
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  };
  void relay();
  metrics.log({ level: 'info', msg: 'worker started' });

  const shutdown = async () => {
    stopped = true;
    await Promise.all([events.close(), jobs.close()]);
    await app.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
