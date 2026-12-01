import { createHash, randomUUID } from 'crypto';
import { Job, Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config';
import { prisma } from '../db';
import { publishJobEvent } from '../jobEvents';
import { requireAuth } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';
import { rateLimit } from '../middleware/rateLimit';
import { enqueueJob, removeFromDlq } from '../queue';
import { getObjectStream, putObject } from '../storage';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 1 } });

/** Strip storage internals before sending a job to clients. */
function toDto(job: Job) {
  const { inputKey, outputKey, fileHash, idempotencyKey, ...rest } = job;
  return { ...rest, downloadable: job.status === 'COMPLETED' && !!outputKey };
}

async function findOwnedJob(req: Request): Promise<Job> {
  const job = await prisma.job.findFirst({ where: { id: req.params.id, userId: req.userId } });
  if (!job) throw new HttpError(404, 'Job not found');
  return job;
}

function replay(res: Response, job: Job) {
  res.setHeader('Idempotent-Replay', 'true');
  res.status(202).location(`/api/jobs/${job.id}`).json({ jobId: job.id, status: job.status });
}

// ---------------------------------------------------------------------------
// POST /api/jobs/upload  -> 202 Accepted (work happens later, in the worker)
// Order matters: auth -> rate limit -> parse body (so rejected calls cost almost nothing)
// ---------------------------------------------------------------------------
router.post(
  '/upload',
  requireAuth,
  rateLimit,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const userId = req.userId!;
    const file = req.file;
    if (!file) throw new HttpError(400, 'Attach a CSV in the "file" field');
    if (!/\.csv$/i.test(file.originalname)) throw new HttpError(400, 'Only .csv files are accepted');

    const idempotencyKey = req.header('Idempotency-Key')?.trim() || null;
    if (idempotencyKey && idempotencyKey.length > 255) throw new HttpError(400, 'Idempotency-Key too long');
    const fileHash = createHash('sha256').update(file.buffer).digest('hex');

    const checkReplay = async (): Promise<Job | null> => {
      if (!idempotencyKey) return null;
      const existing = await prisma.job.findFirst({ where: { userId, idempotencyKey } });
      if (existing && existing.fileHash !== fileHash) {
        throw new HttpError(422, 'Idempotency-Key was already used with a different file');
      }
      return existing;
    };

    const existing = await checkReplay();
    if (existing) return replay(res, existing);

    // 1) Create the DB row first. The unique (userId, idempotencyKey) index makes
    //    concurrent duplicates safe: exactly one insert wins.
    const jobId = randomUUID();
    const inputKey = `uploads/${userId}/${jobId}.csv`;
    let job: Job;
    try {
      job = await prisma.job.create({
        data: { id: jobId, userId, originalName: file.originalname, inputKey, fileHash, idempotencyKey },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const winner = await checkReplay();
        if (winner) return replay(res, winner);
      }
      throw err;
    }

    // 2) Store the raw file, 3) enqueue. If either fails, don't leave a ghost "QUEUED" job.
    try {
      await putObject(inputKey, file.buffer, 'text/csv');
      await enqueueJob({ jobId, userId });
    } catch (err) {
      await prisma.job.update({ where: { id: jobId }, data: { status: 'FAILED', error: 'Could not store or enqueue the upload' } });
      throw err;
    }

    await publishJobEvent({ jobId, userId, status: 'QUEUED', progress: 0, attempts: 0, error: null });
    res.status(202).location(`/api/jobs/${job.id}`).json({ jobId: job.id, status: job.status });
  }),
);

// ---------------------------------------------------------------------------
// Reads. GET /api/jobs?status=FAILED is the Dead Letter Queue view.
// ---------------------------------------------------------------------------
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const status = z.enum(['QUEUED', 'ACTIVE', 'COMPLETED', 'FAILED']).optional().parse(req.query.status);
    const jobs = await prisma.job.findMany({
      where: { userId: req.userId, ...(status ? { status } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json(jobs.map(toDto));
  }),
);

router.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(toDto(await findOwnedJob(req)));
  }),
);

router.get(
  '/:id/download',
  requireAuth,
  asyncHandler(async (req, res) => {
    const job = await findOwnedJob(req);
    if (job.status !== 'COMPLETED' || !job.outputKey) throw new HttpError(409, 'Job output is not ready');
    const stream = await getObjectStream(job.outputKey);
    const safeName = job.originalName.replace(/[^\w.-]/g, '_');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="cleaned-${safeName}"`);
    stream.on('error', (err) => res.destroy(err));
    stream.pipe(res);
  }),
);

// ---------------------------------------------------------------------------
// Manual retry of a dead-lettered job
// ---------------------------------------------------------------------------
router.post(
  '/:id/retry',
  requireAuth,
  asyncHandler(async (req, res) => {
    const job = await findOwnedJob(req);
    // Compare-and-set: only one concurrent click can flip FAILED -> QUEUED.
    const { count } = await prisma.job.updateMany({
      where: { id: job.id, userId: job.userId, status: 'FAILED' },
      data: { status: 'QUEUED', progress: 0, attempts: 0, error: null, summary: Prisma.DbNull },
    });
    if (count === 0) throw new HttpError(409, 'Only failed jobs can be retried');

    await removeFromDlq(job.id);
    await enqueueJob({ jobId: job.id, userId: job.userId });
    await publishJobEvent({ jobId: job.id, userId: job.userId, status: 'QUEUED', progress: 0, attempts: 0, error: null });
    res.status(202).json({ jobId: job.id, status: 'QUEUED' });
  }),
);

export default router;
