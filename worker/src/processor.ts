import { once } from 'events';
import { Prisma } from '@prisma/client';
import { Job, UnrecoverableError } from 'bullmq';
import { parse } from 'csv-parse';
import { stringify } from 'csv-stringify/sync';
import { PassThrough } from 'stream';
import { config } from './config';
import { CsvCleaner } from './csvCleaner';
import { prisma } from './db';
import { setState } from './jobState';
import { getObject, startUpload } from './storage';

export interface JobPayload {
  jobId: string;
  userId: string;
}

async function write(out: PassThrough, data: string): Promise<void> {
  if (!out.write(data)) await once(out, 'drain'); // respect backpressure
}

/**
 * Stream: MinIO object -> CSV parser -> chunks of rows -> cleaner -> MinIO output.
 * The file is never fully in memory. Progress = bytes read / file size.
 * Any thrown error makes BullMQ retry with backoff; the 'failed' handler in index.ts decides
 * whether the job is retried or dead-lettered.
 */
export async function processJob(job: Job<JobPayload>): Promise<void> {
  const { jobId, userId } = job.data;

  const record = await prisma.job.findUnique({ where: { id: jobId } });
  if (!record) throw new UnrecoverableError(`Job ${jobId} not found`); // retrying can't fix this

  await setState(jobId, userId, { status: 'ACTIVE', progress: 0, attempts: job.attemptsMade + 1, error: null });

  const { stream, size } = await getObject(record.inputKey);
  const outputKey = `outputs/${userId}/${jobId}.csv`;
  const cleaner = new CsvCleaner();

  const out = new PassThrough();
  out.on('error', () => undefined); // errors surface through the upload promise / our catch
  const uploadDone = startUpload(outputKey, out);
  uploadDone.catch(() => undefined); // avoid an unhandled rejection if we abort before awaiting it

  let bytesRead = 0;
  stream.on('data', (chunk: Buffer) => {
    bytesRead += chunk.length;
  });
  const parser = parse({ bom: true, skip_empty_lines: true, relax_column_count: true });
  stream.on('error', (err) => parser.destroy(err));
  stream.pipe(parser);

  let chunk: string[][] = [];
  let lastProgress = -1;

  const flush = async () => {
    if (chunk.length === 0) return;
    const cleaned = cleaner.processChunk(chunk);
    chunk = [];
    if (cleaned.length > 0) await write(out, stringify(cleaned));

    const pct = size > 0 ? Math.min(99, Math.floor((bytesRead / size) * 100)) : 0;
    if (pct !== lastProgress) {
      lastProgress = pct;
      await job.updateProgress(pct);
      await setState(jobId, userId, { progress: pct }); // DB + SSE event
    }
  };

  try {
    for await (const row of parser as AsyncIterable<string[]>) {
      if (!cleaner.hasHeader) {
        cleaner.setHeader(row);
        await write(out, stringify([cleaner.header]));
        continue;
      }
      chunk.push(row);
      if (chunk.length >= config.chunkSize) await flush();
    }
    await flush();

    if (!cleaner.hasHeader) throw new Error('CSV file is empty');
    if (cleaner.validRows === 0) throw new Error('CSV contains no valid data rows');

    out.end();
    await uploadDone;
  } catch (err) {
    out.destroy(err instanceof Error ? err : new Error(String(err)));
    stream.destroy();
    throw err;
  }

  await setState(jobId, userId, {
    status: 'COMPLETED',
    progress: 100,
    outputKey,
    error: null,
    summary: cleaner.summary() as unknown as Prisma.InputJsonValue,
  });
}
