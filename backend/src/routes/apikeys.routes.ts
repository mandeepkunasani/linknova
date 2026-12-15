import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { randomToken, sha256 } from '../lib/crypto';
import { badRequest, notFound } from '../lib/errors';
import { body } from '../middleware/validate';
import { requireAuth, requireFeature } from '../middleware/auth';
import { API_SCOPES } from '../middleware/apiKey';
import { audit } from '../services/audit.service';

const r = Router();
r.use(requireAuth);

r.get('/', async (req, res) => {
  const keys = await prisma.aPIKey.findMany({ where: { userId: req.user!.id }, select: { id: true, name: true, prefix: true, scopes: true, requestCount: true, lastUsedAt: true, revokedAt: true, createdAt: true }, orderBy: { createdAt: 'desc' } });
  res.json({ items: keys, scopes: API_SCOPES, apiAccess: req.user!.limits.apiAccess, rateLimitPerMinute: req.user!.limits.apiRequestsPerMinute });
});

r.post('/', requireFeature('apiAccess', 'API access'), body(z.object({ name: z.string().trim().min(1).max(60), scopes: z.array(z.enum(API_SCOPES)).min(1, 'Choose at least one scope') })), async (req, res) => {
  const active = await prisma.aPIKey.count({ where: { userId: req.user!.id, revokedAt: null } });
  if (active >= 10) throw badRequest('You can have at most 10 active API keys');
  const secret = `lnk_live_${randomToken(24)}`;
  const key = await prisma.aPIKey.create({ data: { userId: req.user!.id, name: req.body.name, scopes: req.body.scopes, prefix: secret.slice(0, 14), keyHash: sha256(secret) } });
  await audit(req, 'apikey.created', { entityType: 'APIKey', entityId: key.id });
  // The plaintext secret is returned exactly once and never stored.
  res.status(201).json({ key: { id: key.id, name: key.name, prefix: key.prefix, scopes: key.scopes, createdAt: key.createdAt }, secret });
});

r.delete('/:id', async (req, res) => {
  const n = await prisma.aPIKey.updateMany({ where: { id: String(req.params.id), userId: req.user!.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!n.count) throw notFound('API key not found');
  await audit(req, 'apikey.revoked', { entityType: 'APIKey', entityId: String(req.params.id) });
  res.json({ ok: true });
});

r.get('/usage', async (req, res) => {
  const since = new Date(Date.now() - 13 * 86_400_000);
  since.setUTCHours(0, 0, 0, 0);
  const userId = req.user!.id;
  const daily = await prisma.$queryRaw<{ day: Date; n: bigint; errors: bigint }[]>`
    SELECT date_trunc('day', r."createdAt") AS day, COUNT(*)::bigint AS n, COUNT(*) FILTER (WHERE r.status >= 400)::bigint AS errors
    FROM "ApiRequestLog" r JOIN "APIKey" k ON k.id = r."apiKeyId" WHERE k."userId" = ${userId} AND r."createdAt" >= ${since} GROUP BY 1 ORDER BY 1`;
  const map = new Map(daily.map((d) => [d.day.toISOString().slice(0, 10), d]));
  const points = Array.from({ length: 14 }, (_, i) => {
    const day = new Date(since.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    const d = map.get(day);
    return { date: day, requests: Number(d?.n ?? 0), errors: Number(d?.errors ?? 0) };
  });
  const recent = await prisma.apiRequestLog.findMany({ where: { apiKey: { userId } }, include: { apiKey: { select: { name: true, prefix: true } } }, orderBy: { createdAt: 'desc' }, take: 50 });
  res.json({ points, recent: recent.map((x) => ({ id: x.id, method: x.method, path: x.path, status: x.status, durationMs: x.durationMs, createdAt: x.createdAt, key: x.apiKey })) });
});

export default r;
