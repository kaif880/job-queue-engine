import { Redis } from 'ioredis';
import { Response } from 'express';
import { config, EVENTS_CHANNEL } from './config';
import { redis } from './redis';

export interface JobEvent {
  jobId: string;
  userId: string;
  status: 'QUEUED' | 'ACTIVE' | 'COMPLETED' | 'FAILED';
  progress: number;
  attempts: number;
  error: string | null;
  summary?: unknown;
  downloadable?: boolean;
}

/** Publish an event on Redis pub/sub (the worker does the same from its own process). */
export async function publishJobEvent(event: JobEvent): Promise<void> {
  try {
    await redis.publish(EVENTS_CHANNEL, JSON.stringify(event));
  } catch (err) {
    console.error('Failed to publish job event', err); // events are best-effort; DB is the source of truth
  }
}

// ---- SSE fan-out: Redis pub/sub -> connected browsers of the owning user ----

interface SseClient {
  userId: string;
  res: Response;
}
const clients = new Set<SseClient>();

export function addSseClient(userId: string, res: Response): void {
  const client: SseClient = { userId, res };
  clients.add(client);
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000); // keeps proxies from closing the stream
  res.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(client);
  });
}

export async function startEventSubscriber(): Promise<Redis> {
  const subscriber = new Redis(config.redisUrl); // a subscribed connection can't run other commands
  await subscriber.subscribe(EVENTS_CHANNEL);
  subscriber.on('message', (_channel, message) => {
    let event: { userId?: string };
    try {
      event = JSON.parse(message);
    } catch {
      return;
    }
    for (const client of clients) {
      if (client.userId === event.userId) client.res.write(`event: job\ndata: ${message}\n\n`);
    }
  });
  return subscriber;
}
