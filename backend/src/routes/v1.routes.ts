/** Public developer API, authenticated with API keys (Business plan). */
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { notFound } from '../lib/errors';
import { body, parseQuery } from '../middleware/validate';
import { requireApiKey, requireScope } from '../middleware/apiKey';
import { rateLimit } from '../middleware/rateLimit';
import { createLink, createLinkSchema, deleteLinks, getOwnedLink, linkInclude, serializeLink, updateLink, updateLinkSchema, bulkCreate } from '../services/link.service';
import { breakdown, rangeQuery, resolveRange, summary, timeseries } from '../services/analytics.service';
import { buildLinkWhere, listQuery } from './links.routes';

const r = Router();
r.use(requireApiKey);
r.use(rateLimit({ name: 'api', windowSeconds: 60, max: (req) => req.user!.limits.apiRequestsPerMinute, key: (req) => req.user!.apiKeyId! }));

r.get('/links', requireScope('links:read'), async (req, res) => {
  const q = parseQuery(listQuery, req);
  const where = buildLinkWhere(req.user!.id, q);
  const [items, total] = await Promise.all([
    prisma.shortLink.findMany({ where, include: linkInclude, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.shortLink.count({ where }),
  ]);
  res.json({ data: items.map(serializeLink), meta: { total, page: q.page, pageSize: q.pageSize } });
});

r.post('/links', requireScope('links:write'), body(createLinkSchema), async (req, res) => {
  res.status(201).json({ data: serializeLink(await createLink(req.user!, req.body)) });
});

r.post('/links/bulk', requireScope('links:write'), body(z.object({ links: z.array(createLinkSchema).min(1).max(500) })), async (req, res) => {
  res.status(207).json({ data: await bulkCreate(req.user!, req.body.links) });
});

r.get('/links/:id', requireScope('links:read'), async (req, res) => {
  res.json({ data: serializeLink(await getOwnedLink(req.user!.id, String(req.params.id))) });
});

r.patch('/links/:id', requireScope('links:write'), body(updateLinkSchema), async (req, res) => {
  res.json({ data: serializeLink(await updateLink(req.user!, String(req.params.id), req.body)) });
});

r.delete('/links/:id', requireScope('links:write'), async (req, res) => {
  if (!(await deleteLinks(req.user!.id, [String(req.params.id)]))) throw notFound('Link not found');
  res.status(204).end();
});

r.get('/links/:id/analytics', requireScope('analytics:read'), async (req, res) => {
  const link = await getOwnedLink(req.user!.id, String(req.params.id));
  const q = parseQuery(rangeQuery, req);
  const range = resolveRange(q, req.user!.limits.analyticsRetentionDays);
  const scope = { kind: 'link' as const, userId: req.user!.id, linkId: link.id };
  const [s, series, countries, devices, referrers] = await Promise.all([
    summary(scope, range), timeseries(scope, range, q.interval), breakdown(scope, range, 'country', 10), breakdown(scope, range, 'device', 10), breakdown(scope, range, 'referrer', 10),
  ]);
  res.json({ data: { summary: s, timeseries: series, countries, devices, referrers } });
});

r.get('/analytics/summary', requireScope('analytics:read'), async (req, res) => {
  const q = parseQuery(rangeQuery, req);
  res.json({ data: await summary({ kind: 'user', userId: req.user!.id }, resolveRange(q, req.user!.limits.analyticsRetentionDays)) });
});

export default r;
