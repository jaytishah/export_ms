import { Queue } from 'bullmq';
import { config } from '../config';

export type QueueName = 'events' | 'jobs';
const queues = new Map<QueueName, Queue>();

export const redisConnection = () => {
  const u = new URL(config.redisUrl);
  return { host: u.hostname, port: Number(u.port || 6379), maxRetriesPerRequest: null };
};

export function queue(name: QueueName): Queue {
  let q = queues.get(name);
  if (!q) {
    q = new Queue(name, {
      connection: redisConnection(),
      defaultJobOptions: { attempts: 5, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: 1000, removeOnFail: 1000 },
    });
    queues.set(name, q);
  }
  return q;
}

/** jobId de-duplicates: the same (consumer, event) is never queued twice. */
export function enqueue(name: QueueName, jobName: string, data: Record<string, unknown>, jobId?: string) {
  return queue(name).add(jobName, data, jobId ? { jobId: jobId.replace(/:/g, '_') } : undefined);
}

export async function closeQueues() {
  await Promise.all([...queues.values()].map((q) => q.close()));
  queues.clear();
}
