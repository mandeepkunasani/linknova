import type { Request } from 'express';
import { prisma } from '../lib/prisma';
import { hashIp } from '../lib/crypto';
import { logger } from '../lib/logger';
import type { Prisma } from '../generated/prisma/client';

export async function audit(
  req: Request | null,
  action: string,
  opts: { actorId?: string | null; entityType?: string; entityId?: string; metadata?: Prisma.InputJsonValue } = {},
) {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: opts.actorId ?? req?.user?.id ?? null,
        action,
        entityType: opts.entityType,
        entityId: opts.entityId,
        metadata: opts.metadata,
        ipHash: req ? hashIp(req.ip) : null,
      },
    });
  } catch (e) {
    logger.warn('audit log failed', { action, error: (e as Error).message });
  }
}
