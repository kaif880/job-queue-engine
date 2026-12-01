import { JobStatus, Prisma } from '@prisma/client';
import { prisma } from './db';
import { publishEvent } from './events';

interface Patch {
  status?: JobStatus;
  progress?: number;
  attempts?: number;
  error?: string | null;
  outputKey?: string;
  summary?: Prisma.InputJsonValue;
}

/** Single place where job state changes: write to Postgres, then push the change to the browser. */
export async function setState(jobId: string, userId: string, patch: Patch): Promise<void> {
  const job = await prisma.job.update({ where: { id: jobId }, data: patch });
  await publishEvent({
    jobId,
    userId,
    status: job.status,
    progress: job.progress,
    attempts: job.attempts,
    error: job.error,
    summary: job.summary,
    downloadable: job.status === 'COMPLETED' && !!job.outputKey,
  });
}
