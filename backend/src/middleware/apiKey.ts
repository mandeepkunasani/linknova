import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { sha256 } from '../lib/crypto';
import { forbidden, planLimit, unauthorized } from '../lib/errors';
import { loadAuthUser } from './auth';

export const API_SCOPES = ['links:read', 'links:write', 'analytics:read'] as const;
export type ApiScope = (typeof API_SCOPES)[number];

/** Authenticates `Authorization: Bearer lnk_...` or `X-API-Key`. Keys are stored hashed. */
export async function requireApiKey(req: Request, res: Response, next: NextFunction) {
  const raw = (req.headers['x-api-key'] as string | undefined) ?? req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!raw || !raw.startsWith('lnk_')) throw unauthorized('Missing or malformed API key');
  const key = await prisma.aPIKey.findUnique({ where: { keyHash: sha256(raw) } });
  if (!key || key.revokedAt) throw unauthorized('Invalid or revoked API key');
  const user = await loadAuthUser(key.userId);
  if (!user) throw unauthorized('Account unavailable');
  if (!user.limits.apiAccess) throw planLimit(`API access is not available on the ${user.limits.name} plan`);
  req.user = { ...user, apiKeyId: key.id, apiScopes: key.scopes };

  const started = Date.now();
  res.on('finish', () => {
    // Usage accounting is best-effort; never blocks the response.
    void prisma
      .$transaction([
        prisma.aPIKey.update({ where: { id: key.id }, data: { requestCount: { increment: 1 }, lastUsedAt: new Date() } }),
        prisma.apiRequestLog.create({ data: { apiKeyId: key.id, method: req.method, path: req.originalUrl.slice(0, 300), status: res.statusCode, durationMs: Date.now() - started } }),
      ])
      .catch(() => undefined);
  });
  next();
}

export function requireScope(scope: ApiScope) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user?.apiScopes?.includes(scope)) throw forbidden(`API key is missing the "${scope}" scope`);
    next();
  };
}
