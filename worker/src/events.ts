import { Redis } from 'ioredis';
import { config, EVENTS_CHANNEL } from './config';

const publisher = new Redis(config.redisUrl);

export async function publishEvent(event: Record<string, unknown>): Promise<void> {
  try {
    await publisher.publish(EVENTS_CHANNEL, JSON.stringify(event));
  } catch (err) {
    console.error('Failed to publish event', err); // best-effort: the DB is the source of truth
  }
}

export function closeEvents(): void {
  publisher.disconnect();
}
