import { randomUUID } from 'crypto';
import { Readable } from 'stream';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { enqueueJob, removeFromDlq } from '../src/queue';
import { redis } from '../src/redis';
import { getObjectStream, putObject } from '../src/storage';

// Postgres + Redis are real (start them with docker compose). MinIO and BullMQ are mocked
// so the tests verify *our* logic: auth, rate limit, idempotency, DB writes, enqueue calls.
jest.mock('../src/queue', () => ({
  enqueueJob: jest.fn().mockResolvedValue(undefined),
  removeFromDlq: jest.fn().mockResolvedValue(undefined),
  closeQueues: jest.fn(),
}));
jest.mock('../src/storage', () => ({
  ensureBucket: jest.fn(),
  putObject: jest.fn().mockResolvedValue(undefined),
  getObjectStream: jest.fn(),
}));

const app = createApp();
const EMAIL_SUFFIX = '@jobqueue.test';
const CSV = 'name,age\nAda,36\nLinus,54\n';

async function registerUser() {
  const email = `u-${randomUUID()}${EMAIL_SUFFIX}`;
  const res = await request(app).post('/api/auth/register').send({ email, password: 'password123' });
  return { token: res.body.token as string, userId: res.body.user.id as string, email };
}

function uploadCsv(token: string, opts: { key?: string; content?: string; filename?: string } = {}) {
  const req = request(app)
    .post('/api/jobs/upload')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', Buffer.from(opts.content ?? CSV), { filename: opts.filename ?? 'data.csv', contentType: 'text/csv' });
  return opts.key ? req.set('Idempotency-Key', opts.key) : req;
}

beforeEach(() => jest.clearAllMocks());

afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: { endsWith: EMAIL_SUFFIX } } }); // cascades to jobs
  await prisma.$disconnect();
  await redis.quit();
});

describe('auth', () => {
  it('registers, rejects duplicates, and logs in', async () => {
    const { email } = await registerUser();
    const dup = await request(app).post('/api/auth/register').send({ email, password: 'password123' });
    expect(dup.status).toBe(409);

    const ok = await request(app).post('/api/auth/login').send({ email, password: 'password123' });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toEqual(expect.any(String));

    const bad = await request(app).post('/api/auth/login').send({ email, password: 'wrong-password' });
    expect(bad.status).toBe(401);
  });

  it('validates input', async () => {
    const res = await request(app).post('/api/auth/register').send({ email: 'nope', password: '123' });
    expect(res.status).toBe(400);
  });

  it('protects job routes', async () => {
    expect((await request(app).get('/api/jobs')).status).toBe(401);
    expect((await request(app).post('/api/jobs/upload')).status).toBe(401);
  });
});

describe('POST /api/jobs/upload', () => {
  it('returns 202 immediately, stores the file, creates a QUEUED job and enqueues it', async () => {
    const { token, userId } = await registerUser();
    const res = await uploadCsv(token);

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ jobId: expect.any(String), status: 'QUEUED' });
    expect(res.headers.location).toBe(`/api/jobs/${res.body.jobId}`);

    const job = await prisma.job.findUniqueOrThrow({ where: { id: res.body.jobId } });
    expect(job.status).toBe('QUEUED');
    expect(job.userId).toBe(userId);
    expect(putObject).toHaveBeenCalledTimes(1);
    expect(enqueueJob).toHaveBeenCalledWith({ jobId: res.body.jobId, userId });
  });

  it('rejects missing and non-CSV files', async () => {
    const { token } = await registerUser();
    const none = await request(app).post('/api/jobs/upload').set('Authorization', `Bearer ${token}`);
    expect(none.status).toBe(400);
    const txt = await uploadCsv(token, { filename: 'notes.txt' });
    expect(txt.status).toBe(400);
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('is idempotent: same Idempotency-Key returns the same job and enqueues once', async () => {
    const { token } = await registerUser();
    const key = randomUUID();
    const first = await uploadCsv(token, { key });
    const second = await uploadCsv(token, { key });

    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect(second.body.jobId).toBe(first.body.jobId);
    expect(second.headers['idempotent-replay']).toBe('true');
    expect(enqueueJob).toHaveBeenCalledTimes(1);
    expect(putObject).toHaveBeenCalledTimes(1);
  });

  it('is idempotent under concurrent duplicates', async () => {
    const { token } = await registerUser();
    const key = randomUUID();
    const results = await Promise.all([uploadCsv(token, { key }), uploadCsv(token, { key }), uploadCsv(token, { key })]);
    const ids = new Set(results.map((r) => r.body.jobId));
    expect(results.every((r) => r.status === 202)).toBe(true);
    expect(ids.size).toBe(1);
    expect(enqueueJob).toHaveBeenCalledTimes(1);
  });

  it('rejects reuse of a key with a different file (422)', async () => {
    const { token } = await registerUser();
    const key = randomUUID();
    await uploadCsv(token, { key });
    const res = await uploadCsv(token, { key, content: 'x,y\n9,9\n' });
    expect(res.status).toBe(422);
  });

  it('rate limits with a sliding window (429 + Retry-After)', async () => {
    const { token } = await registerUser();
    for (let i = 0; i < 5; i++) {
      expect((await uploadCsv(token, { content: `a\n${i}\n` })).status).toBe(202);
    }
    const blocked = await uploadCsv(token);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    // another user is unaffected
    const other = await registerUser();
    expect((await uploadCsv(other.token)).status).toBe(202);
  });
});

describe('jobs API', () => {
  it('lists and fetches only your own jobs', async () => {
    const a = await registerUser();
    const b = await registerUser();
    const { body } = await uploadCsv(a.token);

    const list = await request(app).get('/api/jobs').set('Authorization', `Bearer ${a.token}`);
    expect(list.body.map((j: { id: string }) => j.id)).toContain(body.jobId);
    expect(list.body[0]).not.toHaveProperty('inputKey');

    const own = await request(app).get(`/api/jobs/${body.jobId}`).set('Authorization', `Bearer ${a.token}`);
    expect(own.status).toBe(200);
    const foreign = await request(app).get(`/api/jobs/${body.jobId}`).set('Authorization', `Bearer ${b.token}`);
    expect(foreign.status).toBe(404);
  });

  it('retries a FAILED (dead-lettered) job exactly once', async () => {
    const { token, userId } = await registerUser();
    const job = await prisma.job.create({
      data: { userId, originalName: 'bad.csv', inputKey: 'k', fileHash: 'h', status: 'FAILED', attempts: 3, error: 'boom' },
    });

    const res = await request(app).post(`/api/jobs/${job.id}/retry`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(202);
    expect(enqueueJob).toHaveBeenCalledWith({ jobId: job.id, userId });
    expect(removeFromDlq).toHaveBeenCalledWith(job.id);

    const after = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(after.status).toBe('QUEUED');
    expect(after.error).toBeNull();

    // no longer FAILED -> second click is refused
    const again = await request(app).post(`/api/jobs/${job.id}/retry`).set('Authorization', `Bearer ${token}`);
    expect(again.status).toBe(409);
    expect(enqueueJob).toHaveBeenCalledTimes(1);
  });

  it('downloads processed output only when COMPLETED', async () => {
    const { token, userId } = await registerUser();
    const pending = await prisma.job.create({ data: { userId, originalName: 'a.csv', inputKey: 'k', fileHash: 'h' } });
    const notReady = await request(app).get(`/api/jobs/${pending.id}/download`).set('Authorization', `Bearer ${token}`);
    expect(notReady.status).toBe(409);

    const done = await prisma.job.create({
      data: { userId, originalName: 'a.csv', inputKey: 'k', outputKey: 'outputs/x.csv', fileHash: 'h', status: 'COMPLETED', progress: 100 },
    });
    (getObjectStream as jest.Mock).mockResolvedValue(Readable.from(['name,age\nAda,36\n']));
    const res = await request(app).get(`/api/jobs/${done.id}/download`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('cleaned-a.csv');
    expect(res.text).toBe('name,age\nAda,36\n');
  });
});
