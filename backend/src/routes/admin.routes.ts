import { Router } from 'express';
import os from 'node:os';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { kv } from '../lib/kv';
import { badRequest, notFound } from '../lib/errors';
import { body, parseQuery } from '../middleware/validate';
import { requireAuth, requireRole } from '../middleware/auth';
import { invalidateLinksById, invalidateUserLinks } from '../services/link-cache.service';
import { serializeLink, linkInclude } from '../services/link.service';
import { breakdown, rangeQuery, resolveRange, summary, timeseries } from '../services/analytics.service';
import { clickQueueLength } from '../services/click-queue.service';
import { revokeAllSessions } from '../services/auth.service';
import { audit } from '../services/audit.service';
import { notify } from '../services/notification.service';
import { features } from '../config/env';
import { Prisma } from '../generated/prisma/client';

const r = Router();
r.use(requireAuth, requireRole('ADMIN'));

const page = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25), search: z.string().max(200).optional() });

r.get('/stats', async (_req, res) => {
  const since30 = new Date(Date.now() - 30 * 86_400_000);
  const [users, activeUsers, links, redirects, suspicious, reported, openReports, plans] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { lastLoginAt: { gte: since30 } } }),
    prisma.shortLink.count(),
    prisma.shortLink.aggregate({ _sum: { clickCount: true } }),
    prisma.shortLink.count({ where: { OR: [{ moderationStatus: 'FLAGGED' }, { riskLevel: { in: ['MEDIUM', 'HIGH'] } }] } }),
    prisma.shortLink.count({ where: { abuseReports: { some: {} } } }),
    prisma.abuseReport.count({ where: { status: 'OPEN' } }),
    prisma.subscription.groupBy({ by: ['plan'], _count: { _all: true } }),
  ]);
  res.json({
    totalUsers: users, activeUsers30d: activeUsers, totalLinks: links, totalRedirects: redirects._sum.clickCount ?? 0,
    suspiciousLinks: suspicious, reportedLinks: reported, openReports, plans: Object.fromEntries(plans.map((p) => [p.plan, p._count._all])),
  });
});

r.get('/analytics', async (req, res) => {
  const q = parseQuery(rangeQuery, req);
  const range = resolveRange(q, 3650);
  const scope = { kind: 'platform' as const };
  const [s, series, countries, devices, referrers, signups] = await Promise.all([
    summary(scope, range), timeseries(scope, range, q.interval), breakdown(scope, range, 'country', 10), breakdown(scope, range, 'device', 10), breakdown(scope, range, 'referrer', 10),
    prisma.$queryRaw<{ day: Date; n: bigint }[]>`SELECT date_trunc('day', "createdAt") AS day, COUNT(*)::bigint AS n FROM "User" WHERE "createdAt" >= ${range.from} GROUP BY 1 ORDER BY 1`,
  ]);
  res.json({ summary: s, timeseries: series, countries, devices, referrers, signups: signups.map((x) => ({ date: x.day.toISOString().slice(0, 10), count: Number(x.n) })) });
});

r.get('/users', async (req, res) => {
  const q = parseQuery(page.extend({ status: z.enum(['ACTIVE', 'SUSPENDED']).optional(), plan: z.enum(['FREE', 'PRO', 'BUSINESS']).optional() }), req);
  const where: Prisma.UserWhereInput = {
    ...(q.search ? { OR: [{ email: { contains: q.search, mode: 'insensitive' } }, { name: { contains: q.search, mode: 'insensitive' } }] } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(q.plan ? { subscription: { plan: q.plan } } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
      select: { id: true, email: true, name: true, role: true, status: true, emailVerified: true, createdAt: true, lastLoginAt: true, subscription: { select: { plan: true, status: true, currentPeriodEnd: true } }, _count: { select: { links: true } } },
    }),
    prisma.user.count({ where }),
  ]);
  res.json({ items, total, page: q.page, pageSize: q.pageSize });
});

r.patch(
  '/users/:id',
  body(z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']).optional(), role: z.enum(['USER', 'ADMIN']).optional(), plan: z.enum(['FREE', 'PRO', 'BUSINESS']).optional(), periodDays: z.number().int().min(1).max(3650).optional() })),
  async (req, res) => {
    const id = String(req.params.id);
    if (id === req.user!.id && (req.body.status === 'SUSPENDED' || req.body.role === 'USER')) throw badRequest('You cannot suspend or demote yourself');
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw notFound('User not found');
    const { plan, periodDays, ...rest } = req.body;
    await prisma.$transaction(async (tx) => {
      if (Object.keys(rest).length) await tx.user.update({ where: { id }, data: rest });
      if (plan) {
        const end = plan === 'FREE' ? null : new Date(Date.now() + (periodDays ?? 30) * 86_400_000);
        await tx.subscription.upsert({ where: { userId: id }, create: { userId: id, plan, currentPeriodEnd: end }, update: { plan, status: 'ACTIVE', currentPeriodEnd: end, cancelAtPeriodEnd: false } });
      }
    });
    if (rest.status === 'SUSPENDED') await revokeAllSessions(id, undefined, 'suspended');
    if (rest.status) await invalidateUserLinks(id); // suspended owners' links stop redirecting
    await audit(req, 'admin.user_updated', { entityType: 'User', entityId: id, metadata: req.body });
    res.json({ ok: true });
  },
);

r.get('/links', async (req, res) => {
  const q = parseQuery(page.extend({ filter: z.enum(['all', 'flagged', 'blocked', 'reported', 'risky']).default('all') }), req);
  const where: Prisma.ShortLinkWhereInput = {
    ...(q.search ? { OR: [{ code: { contains: q.search, mode: 'insensitive' } }, { destinationUrl: { contains: q.search, mode: 'insensitive' } }, { user: { email: { contains: q.search, mode: 'insensitive' } } }] } : {}),
    ...(q.filter === 'flagged' ? { moderationStatus: 'FLAGGED' } : {}),
    ...(q.filter === 'blocked' ? { moderationStatus: 'BLOCKED' } : {}),
    ...(q.filter === 'reported' ? { abuseReports: { some: {} } } : {}),
    ...(q.filter === 'risky' ? { riskLevel: { in: ['MEDIUM', 'HIGH'] } } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.shortLink.findMany({ where, include: { ...linkInclude, user: { select: { id: true, email: true } }, _count: { select: { abuseReports: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.shortLink.count({ where }),
  ]);
  res.json({ items: items.map((l) => ({ ...serializeLink(l), owner: l.user, reportCount: l._count.abuseReports })), total, page: q.page, pageSize: q.pageSize });
});

r.post('/links/:id/moderate', body(z.object({ action: z.enum(['block', 'unblock', 'approve']), note: z.string().max(500).optional() })), async (req, res) => {
  const link = await prisma.shortLink.findUnique({ where: { id: String(req.params.id) } });
  if (!link) throw notFound('Link not found');
  const status = req.body.action === 'block' ? 'BLOCKED' : 'NONE';
  await prisma.shortLink.update({ where: { id: link.id }, data: { moderationStatus: status } });
  await invalidateLinksById([link.id]);
  await audit(req, `admin.link_${req.body.action}`, { entityType: 'ShortLink', entityId: link.id, metadata: { note: req.body.note ?? null } });
  if (req.body.action === 'block') void notify(link.userId, 'link.blocked', 'A link was blocked', `/${link.code} was blocked by our trust & safety team.${req.body.note ? ` Note: ${req.body.note}` : ''}`);
  if (req.body.action === 'approve' && link.moderationStatus === 'FLAGGED') void notify(link.userId, 'link.approved', 'Link approved', `/${link.code} passed review and no longer shows a warning page.`);
  res.json({ ok: true, moderationStatus: status });
});

r.get('/reports', async (req, res) => {
  const q = parseQuery(page.extend({ status: z.enum(['OPEN', 'RESOLVED', 'DISMISSED']).optional() }), req);
  const where: Prisma.AbuseReportWhereInput = q.status ? { status: q.status } : {};
  const [items, total] = await Promise.all([
    prisma.abuseReport.findMany({ where, include: { link: { select: { id: true, code: true, destinationUrl: true, moderationStatus: true, user: { select: { email: true } } } }, resolvedBy: { select: { email: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.abuseReport.count({ where }),
  ]);
  res.json({ items: items.map(({ reporterIpHash: _omit, ...rest }) => rest), total, page: q.page, pageSize: q.pageSize });
});

r.patch('/reports/:id', body(z.object({ status: z.enum(['RESOLVED', 'DISMISSED']), note: z.string().max(500).optional(), blockLink: z.boolean().optional() })), async (req, res) => {
  const rep = await prisma.abuseReport.findUnique({ where: { id: String(req.params.id) } });
  if (!rep) throw notFound('Report not found');
  await prisma.abuseReport.update({ where: { id: rep.id }, data: { status: req.body.status, resolutionNote: req.body.note, resolvedAt: new Date(), resolvedById: req.user!.id } });
  if (req.body.blockLink && rep.linkId) {
    await prisma.shortLink.update({ where: { id: rep.linkId }, data: { moderationStatus: 'BLOCKED' } });
    await invalidateLinksById([rep.linkId]);
  }
  await audit(req, 'admin.report_' + req.body.status.toLowerCase(), { entityType: 'AbuseReport', entityId: rep.id, metadata: { blockLink: Boolean(req.body.blockLink) } });
  res.json({ ok: true });
});

r.get('/subscriptions', async (req, res) => {
  const q = parseQuery(page, req);
  const where: Prisma.SubscriptionWhereInput = { plan: { not: 'FREE' }, ...(q.search ? { user: { email: { contains: q.search, mode: 'insensitive' } } } : {}) };
  const [items, total, revenue] = await Promise.all([
    prisma.subscription.findMany({ where, include: { user: { select: { id: true, email: true, name: true } } }, orderBy: { updatedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.subscription.count({ where }),
    prisma.payment.aggregate({ where: { status: 'PAID' }, _sum: { amount: true }, _count: { _all: true } }),
  ]);
  res.json({ items, total, page: q.page, pageSize: q.pageSize, revenuePaise: revenue._sum.amount ?? 0, paidPayments: revenue._count._all });
});

r.get('/audit', async (req, res) => {
  const q = parseQuery(page.extend({ action: z.string().max(60).optional() }), req);
  const where: Prisma.AuditLogWhereInput = q.action ? { action: { startsWith: q.action } } : {};
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ where, include: { actor: { select: { email: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.auditLog.count({ where }),
  ]);
  res.json({ items: items.map(({ ipHash: _omit, ...rest }) => rest), total, page: q.page, pageSize: q.pageSize });
});

r.get('/health', async (_req, res) => {
  const t0 = Date.now();
  let db = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    db = true;
  } catch {
    /* down */
  }
  const dbMs = Date.now() - t0;
  const t1 = Date.now();
  const cache = await kv.ping();
  const cacheMs = Date.now() - t1;
  const mem = process.memoryUsage();
  res.json({
    status: db && cache ? 'ok' : 'degraded',
    database: { ok: db, latencyMs: dbMs },
    cache: { ok: cache, kind: kv.kind, latencyMs: cacheMs },
    clickQueue: { pending: await clickQueueLength().catch(() => -1) },
    process: { uptimeSeconds: Math.round(process.uptime()), rssMb: Math.round(mem.rss / 1e6), heapUsedMb: Math.round(mem.heapUsed / 1e6), node: process.version },
    host: { loadAvg: os.loadavg().map((x) => Math.round(x * 100) / 100), cpus: os.cpus().length, freeMemMb: Math.round(os.freemem() / 1e6) },
    integrations: features,
  });
});

export default r;
