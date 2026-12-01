import 'dotenv/config';

const num = (value: string | undefined, fallback: number) =>
  value !== undefined && value !== '' ? Number(value) : fallback;

export const QUEUE_NAME = 'csv-jobs';
export const DLQ_NAME = 'csv-jobs-dlq';
export const EVENTS_CHANNEL = 'job-events';

export const config = {
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  concurrency: num(process.env.WORKER_CONCURRENCY, 2),
  chunkSize: num(process.env.CHUNK_SIZE, 500),
  s3: {
    endpoint: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
    region: process.env.S3_REGION ?? 'us-east-1',
    accessKey: process.env.S3_ACCESS_KEY ?? 'minioadmin',
    secretKey: process.env.S3_SECRET_KEY ?? 'minioadmin',
    bucket: process.env.S3_BUCKET ?? 'csv-jobs',
  },
};

export function bullConnection() {
  const url = new URL(config.redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password ? decodeURIComponent(url.password) : undefined,
    maxRetriesPerRequest: null as null,
  };
}
