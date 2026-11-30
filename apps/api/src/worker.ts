import 'reflect-metadata';
import { assertProductionConfig } from './config';
import { setTimeout as wait } from 'node:timers/promises';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app';
import { metrics } from './core/metrics';
import { closeDb } from './db/client';
import { ImportService } from './modules/imports';
import { ISSUE_EXPORT_PDFS, TradeDocumentsService } from './modules/trade-documents';
import { processNextJob } from './jobs/queues';
import { relayOutbox, runQueuedEvent, sweepClocks } from './jobs/consumers';

async function main() {
  assertProductionConfig();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const imports = app.get(ImportService);
  const documents = app.get(TradeDocumentsService);
  const stop = new AbortController();
  process.once('SIGTERM', () => stop.abort());
  process.once('SIGINT', () => stop.abort());

  const poll = async (name: string, work: () => Promise<boolean | number>, idleMs = 500) => {
    while (!stop.signal.aborted) {
      let delay = idleMs;
      try {
        if (await work()) continue;
      } catch (e) {
        metrics.log({ level: 'error', msg: name, err: (e as Error).message });
        delay = 2000;
      }
      await wait(delay, undefined, { signal: stop.signal }).catch(() => {});
    }
  };

  metrics.log({ level: 'info', msg: 'worker started' });
  await Promise.all([
    poll('outbox relay', relayOutbox),
    poll('event jobs', () => processNextJob('events', runQueuedEvent)),
    poll('background jobs', () => processNextJob('jobs', (job) => job.job_name === ISSUE_EXPORT_PDFS ? documents.process(job) : imports.runQueued(job))),
    poll('clock sweep', async () => { await sweepClocks(); return false; }, 60_000),
  ]);
  await app.close();
  await closeDb();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
