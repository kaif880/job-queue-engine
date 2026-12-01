import { Queue, Worker } from 'bullmq';
import { bullConnection, config, DLQ_NAME, QUEUE_NAME } from './config';
import { prisma } from './db';
import { closeEvents } from './events';
import { setState } from './jobState';
import { JobPayload, processJob } from './processor';

const worker = new Worker<JobPayload>(QUEUE_NAME, processJob, {
  connection: bullConnection(),
  concurrency: config.concurrency,
});

// Dead Letter Queue: a plain BullMQ queue with no consumer, kept for inspection / replay.
const dlq = new Queue(DLQ_NAME, { connection: bullConnection() });

// Fires after *every* failed attempt. BullMQ has already scheduled the backoff retry if attempts remain.
worker.on('failed', async (job, err) => {
  if (!job) return;
  const { jobId, userId } = job.data;
  const maxAttempts = job.opts.attempts ?? 1;
  const exhausted = err.name === 'UnrecoverableError' || job.attemptsMade >= maxAttempts;

  try {
    if (exhausted) {
      await setState(jobId, userId, { status: 'FAILED', error: err.message });
      await dlq.add(
        'dead-job',
        { jobId, userId, reason: err.message, attempts: job.attemptsMade, failedAt: new Date().toISOString() },
        { jobId: `dlq_${jobId}` },
      );
      console.error(`[dlq] job ${jobId} moved to DLQ: ${err.message}`);
    } else {
      await setState(jobId, userId, {
        status: 'QUEUED',
        error: `Attempt ${job.attemptsMade}/${maxAttempts} failed: ${err.message}. Retrying with backoff…`,
      });
      console.warn(`[retry] job ${jobId} attempt ${job.attemptsMade}/${maxAttempts} failed: ${err.message}`);
    }
  } catch (e) {
    console.error('Failed to record job failure', e);
  }
});

worker.on('completed', (job) => console.log(`[done] job ${job.data.jobId}`));
worker.on('error', (err) => console.error('Worker error', err));

console.log(`Worker started (concurrency=${config.concurrency}, chunkSize=${config.chunkSize})`);

async function shutdown() {
  await worker.close(); // waits for in-flight jobs
  await dlq.close();
  closeEvents();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
