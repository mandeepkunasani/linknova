import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';

export async function notify(userId: string, type: string, title: string, body: string) {
  try {
    await prisma.notification.create({ data: { userId, type, title, body } });
  } catch (e) {
    logger.warn('notification failed', { error: (e as Error).message });
  }
}
