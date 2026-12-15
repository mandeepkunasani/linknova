import { env } from './config/env';
import { createApp } from './app';
import { prisma } from './lib/prisma';
import { closeKv } from './lib/kv';
import { logger } from './lib/logger';
import { flushClickQueue, startClickWorker, stopClickWorker } from './services/click-queue.service';

const app = createApp();
const server = app.listen(env.PORT, () => logger.info(`LinkNova API listening on :${env.PORT}`, { env: env.NODE_ENV }));
startClickWorker(1000);

async function shutdown(signal: string) {
  logger.info('shutting down', { signal });
  server.close();
  stopClickWorker();
  try {
    await flushClickQueue();
  } catch (e) {
    logger.error('final click flush failed', { error: (e as Error).message });
  }
  await prisma.$disconnect();
  closeKv();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
