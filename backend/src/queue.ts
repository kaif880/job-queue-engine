import { Queue } from 'bullmq';
import { bullConnection, DLQ_NAME, QUEUE_NAME } from './config';

export interface JobPayload {
  jobId: string;
  userId: string;
}

export const jobQueue = new Queue<JobPayload>(QUEUE_NAME, {
  connection: bullConnection(),
  defaultJobOptions: {
    attempts: 3, // 1 try + 2 retries
    backoff: { type: 'exponential', delay: 2000 }, // 2s, 4s
    removeOnComplete: { count: 1000 },
    removeOnFail: { count: 1000 },
  },
});

// The worker writes exhausted jobs here; the API only needs it to clear entries on manual retry.
const dlqQueue = new Queue(DLQ_NAME, { connection: bullConnection() });

export async function enqueueJob(payload: JobPayload): Promise<void> {
  // Unique BullMQ id per run so a manual retry never collides with the old (failed) entry.
  await jobQueue.add('process-csv', payload, { jobId: `${payload.jobId}_${Date.now()}` });
}

export async function removeFromDlq(jobId: string): Promise<void> {
  const entry = await dlqQueue.getJob(`dlq_${jobId}`);
  if (entry) await entry.remove();
}

export async function closeQueues(): Promise<void> {
  await Promise.all([jobQueue.close(), dlqQueue.close()]);
}
