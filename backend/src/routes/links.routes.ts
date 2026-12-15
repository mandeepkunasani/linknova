import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { body, parseQuery } from '../middleware/validate';
import { requireAuth, requireVerified } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { badRequest, notFound } from '../lib/errors';
import { Prisma } from '../generated/prisma/client';
import {
  bulkCreate, createLink, createLinkSchema, deleteLinks, getOwnedLink, linkInclude, monthlyUsage, serializeLink, setLinksActive, updateLink, updateLinkSchema,
} from '../services/link.service';
import { validateCustomAlias } from '../services/alias.service';
import { invalidateLinksById } from '../services/link-cache.service';

const r = Router();
r.use(requireAuth);

export const listQuery = z.object({
  search: z.string().max(200).optional(),
  status: z.enum(['active', 'disabled', 'expired', 'scheduled', 'protected', 'flagged']).optional(),
  folderId: z.string().optional(),
  tag: z.string().max(32).optional(),
  campaign: z.string().max(100).optional(),
  domainId: z.string().optional(),
  sort: z.enum(['createdAt', 'clicks', 'title', 'lastClickedAt']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export function buildLinkWhere(userId: string, q: z.infer<typeof listQuery>): Prisma.ShortLinkWhereInput {
  const now = new Date();
  const where: Prisma.ShortLinkWhereInput = { userId };
  const and: Prisma.ShortLinkWhereInput[] = [];
  if (q.search) {
    const s = q.search.trim();
    and.push({ OR: [{ code: { contains: s, mode: 'insensitive' } }, { title: { contains: s, mode: 'insensitive' } }, { destinationUrl: { contains: s, mode: 'insensitive' } }, { tags: { has: s.toLowerCase() } }] });
  }
  if (q.folderId) and.push({ folderId: q.folderId === 'none' ? null : q.folderId });
  if (q.tag) and.push({ tags: { has: q.tag.toLowerCase() } });
  if (q.campaign) and.push({ OR: [{ campaignName: q.campaign }, { campaignLinks: { some: { campaign: { name: q.campaign } } } }] });
  if (q.domainId) and.push({ domainId: q.domainId === 'default' ? null : q.domainId });
  switch (q.status) {
    case 'active':
      and.push({ isActive: true, moderationStatus: { not: 'BLOCKED' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, { OR: [{ activatesAt: null }, { activatesAt: { lte: now } }] });
      break;
    case 'disabled':
      and.push({ OR: [{ isActive: false }, { moderationStatus: 'BLOCKED' }] });
      break;
    case 'expired':
      and.push({ expiresAt: { lte: now } });
      break;
    case 'scheduled':
      and.push({ activatesAt: { gt: now } });
      break;
    case 'protected':
      and.push({ passwordHash: { not: null } });
      break;
    case 'flagged':
      and.push({ moderationStatus: { not: 'NONE' } });
      break;
  }
  if (and.length) where.AND = and;
  return where;
}

r.get('/', async (req, res) => {
  const q = parseQuery(listQuery, req);
  const where = buildLinkWhere(req.user!.id, q);
  const orderBy: Prisma.ShortLinkOrderByWithRelationInput =
    q.sort === 'clicks' ? { clickCount: q.order } : q.sort === 'title' ? { title: { sort: q.order, nulls: 'last' } } : q.sort === 'lastClickedAt' ? { lastClickedAt: { sort: q.order, nulls: 'last' } } : { createdAt: q.order };
  const [items, total] = await Promise.all([
    prisma.shortLink.findMany({ where, include: linkInclude, orderBy: [orderBy, { id: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.shortLink.count({ where }),
  ]);
  res.json({ items: items.map(serializeLink), total, page: q.page, pageSize: q.pageSize, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) });
});

const createLimiter = rateLimit({ name: 'link-create', windowSeconds: 60, max: 60, key: (req) => req.user!.id });

r.post('/', requireVerified, createLimiter, body(createLinkSchema), async (req, res) => {
  const link = await createLink(req.user!, req.body);
  res.status(201).json({ link: serializeLink(link) });
});

r.post('/bulk', requireVerified, rateLimit({ name: 'link-bulk', windowSeconds: 60, max: 5, key: (req) => req.user!.id }), body(z.object({ links: z.array(createLinkSchema).min(1).max(1000) })), async (req, res) => {
  const results = await bulkCreate(req.user!, req.body.links);
  res.status(207).json({ results, created: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length });
});

r.post(
  '/bulk-action',
  body(z.object({ ids: z.array(z.string()).min(1).max(500), action: z.enum(['delete', 'enable', 'disable', 'move']), folderId: z.string().nullable().optional() })),
  async (req, res) => {
    const { ids, action, folderId } = req.body;
    let affected = 0;
    if (action === 'delete') affected = await deleteLinks(req.user!.id, ids);
    else if (action === 'enable' || action === 'disable') affected = await setLinksActive(req.user!.id, ids, action === 'enable');
    else {
      if (folderId) {
        const f = await prisma.folder.findFirst({ where: { id: folderId, userId: req.user!.id } });
        if (!f) throw badRequest('Folder not found');
      }
      affected = (await prisma.shortLink.updateMany({ where: { id: { in: ids }, userId: req.user!.id }, data: { folderId: folderId ?? null } })).count;
      await invalidateLinksById(ids);
    }
    res.json({ affected });
  },
);

r.get('/meta', async (req, res) => {
  const userId = req.user!.id;
  const [tagRows, used] = await Promise.all([
    prisma.$queryRaw<{ tag: string; n: bigint }[]>`SELECT unnest(tags) AS tag, COUNT(*)::bigint AS n FROM "ShortLink" WHERE "userId" = ${userId} GROUP BY 1 ORDER BY 2 DESC LIMIT 100`,
    monthlyUsage(userId),
  ]);
  res.json({
    tags: tagRows.map((t) => ({ tag: t.tag, count: Number(t.n) })),
    usage: { linksThisMonth: used, linksPerMonth: req.user!.limits.linksPerMonth },
  });
});

r.get('/check-alias', async (req, res) => {
  const { alias, domainId } = parseQuery(z.object({ alias: z.string().max(60), domainId: z.string().optional() }), req);
  try {
    validateCustomAlias(alias);
  } catch (e) {
    return res.json({ available: false, reason: (e as Error).message });
  }
  const exists = await prisma.shortLink.findUnique({ where: { domainKey_code: { domainKey: domainId ?? '', code: alias.trim() } }, select: { id: true } });
  res.json({ available: !exists, reason: exists ? 'Already taken' : null });
});

r.get('/:id', async (req, res) => {
  res.json({ link: serializeLink(await getOwnedLink(req.user!.id, String(req.params.id))) });
});

r.patch('/:id', body(updateLinkSchema), async (req, res) => {
  res.json({ link: serializeLink(await updateLink(req.user!, String(req.params.id), req.body)) });
});

r.delete('/:id', async (req, res) => {
  const n = await deleteLinks(req.user!.id, [String(req.params.id)]);
  if (!n) throw notFound('Link not found');
  res.json({ ok: true });
});

export default r;
