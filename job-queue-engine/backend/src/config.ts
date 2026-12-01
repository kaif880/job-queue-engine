import 'dotenv/config';

const num = (value: string | undefined, fallback: number) =>
  value !== undefined && value !== '' ? Number(value) : fallback;

const isProd = process.env.NODE_ENV === 'production';
if (isProd && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}

export const QUEUE_NAME = 'csv-jobs';
export const DLQ_NAME = 'csv-jobs-dlq';
export const EVENTS_CHANNEL = 'job-events';

export const config = {
  port: num(process.env.PORT, 4000),
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '1d',
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
  maxUploadBytes: num(process.env.MAX_UPLOAD_MB, 10) * 1024 * 1024,
  rateLimit: {
    max: num(process.env.RATE_LIMIT_MAX, 10),
    windowMs: num(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
  },
  s3: {
    endpoint: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
    region: process.env.S3_REGION ?? 'us-east-1',
    accessKey: process.env.S3_ACCESS_KEY ?? 'minioadmin',
    secretKey: process.env.S3_SECRET_KEY ?? 'minioadmin',
    bucket: process.env.S3_BUCKET ?? 'csv-jobs',
  },
};

/** BullMQ takes connection *options* (it creates its own ioredis clients). */
export function bullConnection() {
  const url = new URL(config.redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password ? decodeURIComponent(url.password) : undefined,
    maxRetriesPerRequest: null as null,
  };
}
