import { createApp } from './app';
import { config } from './config';
import { prisma } from './db';
import { startEventSubscriber } from './jobEvents';
import { closeQueues } from './queue';
import { redis } from './redis';
import { ensureBucket } from './storage';

async function main() {
  await ensureBucket();
  const subscriber = await startEventSubscriber();
  const server = createApp().listen(config.port, () => console.log(`API listening on :${config.port}`));

  const shutdown = async () => {
    server.close();
    subscriber.disconnect();
    await closeQueues();
    await prisma.$disconnect();
    redis.disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
