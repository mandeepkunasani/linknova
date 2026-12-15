import { Router, type Request } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { notFound, planLimit } from '../lib/errors';
import { parseQuery } from '../middleware/validate';
import { requireAuth, type AuthUser } from '../middleware/auth';
import { breakdown, DIMENSIONS, exportCsv, hourly, rangeQuery, resolveRange, summary, timeseries, topLinks, type Dimension, type Scope } from '../services/analytics.service';

const r = Router();
r.use(requireAuth);

/** Resolves ?linkId / ?campaignId / ?domainId into an ownership-checked scope. */
export async function scopeFor(user: AuthUser, q: { linkId?: string; campaignId?: string; domainId?: string }): Promise<Scope> {
  if (q.linkId) {
    if (!(await prisma.shortLink.findFirst({ where: { id: q.linkId, userId: user.id }, select: { id: true } }))) throw notFound('Link not found');
    return { kind: 'link', userId: user.id, linkId: q.linkId };
  }
  if (q.campaignId) {
    if (!user.limits.campaigns) throw planLimit(`Campaign analytics are not available on the ${user.limits.name} plan`, { feature: 'campaigns' });
    if (!(await prisma.campaign.findFirst({ where: { id: q.campaignId, userId: user.id }, select: { id: true } }))) throw notFound('Campaign not found');
    return { kind: 'campaign', userId: user.id, campaignId: q.campaignId };
  }
  if (q.domainId) {
    if (!(await prisma.customDomain.findFirst({ where: { id: q.domainId, userId: user.id }, select: { id: true } }))) throw notFound('Domain not found');
    return { kind: 'domain', userId: user.id, domainId: q.domainId };
  }
  return { kind: 'user', userId: user.id };
}

const q = rangeQuery.extend({ linkId: z.string().optional(), campaignId: z.string().optional(), domainId: z.string().optional() });

async function ctx(req: Request) {
  const query = parseQuery(q, req);
  const scope = await scopeFor(req.user!, query);
  const range = resolveRange(query, req.user!.limits.analyticsRetentionDays);
  return { query, scope, range };
}

const advanced = (user: AuthUser) => {
  if (!user.limits.advancedAnalytics) throw planLimit(`Advanced analytics are available on Pro and Business plans`, { feature: 'advancedAnalytics' });
};

r.get('/summary', async (req, res) => {
  const { scope, range } = await ctx(req);
  res.json(await summary(scope, range));
});

r.get('/timeseries', async (req, res) => {
  const { scope, range, query } = await ctx(req);
  res.json({ interval: query.interval, points: await timeseries(scope, range, query.interval) });
});

r.get('/top-links', async (req, res) => {
  const { scope, range } = await ctx(req);
  res.json({ items: await topLinks(scope, range) });
});

r.get('/hourly', async (req, res) => {
  advanced(req.user!);
  const { scope, range, query } = await ctx(req);
  res.json({ tz: query.tz ?? 'UTC', points: await hourly(scope, range, query.tz) });
});

r.get('/breakdown/:dimension', async (req, res) => {
  advanced(req.user!);
  const dim = z.enum(Object.keys(DIMENSIONS) as [Dimension, ...Dimension[]]).parse(req.params.dimension);
  const { scope, range } = await ctx(req);
  res.json({ dimension: dim, items: await breakdown(scope, range, dim) });
});

/** One call for the dashboard: everything the plan allows. */
r.get('/dashboard', async (req, res) => {
  const { scope, range, query } = await ctx(req);
  const isAdvanced = req.user!.limits.advancedAnalytics;
  const [sum, series, top] = await Promise.all([summary(scope, range), timeseries(scope, range, query.interval), topLinks(scope, range)]);
  let adv = null;
  if (isAdvanced) {
    const dims: Dimension[] = ['country', 'region', 'city', 'device', 'browser', 'os', 'referrer'];
    const [hours, ...bds] = await Promise.all([hourly(scope, range, query.tz), ...dims.map((d) => breakdown(scope, range, d, 10))]);
    adv = { hourly: hours, ...Object.fromEntries(dims.map((d, i) => [d, bds[i]])) };
  }
  res.json({ summary: sum, timeseries: series, topLinks: top, advanced: adv, plan: { advancedAnalytics: isAdvanced, retentionDays: req.user!.limits.analyticsRetentionDays, csvExport: req.user!.limits.csvExport } });
});

r.get('/export.csv', async (req, res) => {
  if (!req.user!.limits.csvExport) throw planLimit('CSV export is available on Pro and Business plans', { feature: 'csvExport' });
  const { scope, range } = await ctx(req);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="linknova-analytics-${range.from.toISOString().slice(0, 10)}-to-${range.to.toISOString().slice(0, 10)}.csv"`);
  res.send(await exportCsv(scope, range));
});

export default r;
