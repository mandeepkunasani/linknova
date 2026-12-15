import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { badRequest, notFound } from '../lib/errors';
import { body, parseQuery } from '../middleware/validate';
import { requireAuth, requireFeature } from '../middleware/auth';
import { invalidateLinksById } from '../services/link-cache.service';
import { serializeLink, linkInclude } from '../services/link.service';
import { rangeQuery, resolveRange, summary, timeseries, toCsv, type Scope } from '../services/analytics.service';

const r = Router();
r.use(requireAuth, requireFeature('campaigns', 'Campaign management'));

const utm = z.string().trim().max(100).regex(/^[\w.\-+ ]*$/, 'UTM values may contain letters, numbers, spaces and . - _ +').optional().nullable();
const campaignSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  description: z.string().max(500).optional().nullable(),
  utmSource: utm,
  utmMedium: utm,
  utmCampaign: utm,
  startDate: z.coerce.date().optional().nullable(),
  endDate: z.coerce.date().optional().nullable(),
  conversionTracking: z.boolean().optional(),
});

async function owned(userId: string, id: string) {
  const c = await prisma.campaign.findFirst({ where: { id, userId } });
  if (!c) throw notFound('Campaign not found');
  return c;
}

async function campaignLinkIds(id: string) {
  return (await prisma.campaignLink.findMany({ where: { campaignId: id }, select: { linkId: true } })).map((l) => l.linkId);
}

r.get('/', async (req, res) => {
  const range = resolveRange(parseQuery(rangeQuery, req), req.user!.limits.analyticsRetentionDays);
  const campaigns = await prisma.campaign.findMany({ where: { userId: req.user!.id }, include: { _count: { select: { links: true, conversions: true } } }, orderBy: { createdAt: 'desc' } });
  const items = await Promise.all(
    campaigns.map(async (c) => {
      const s = await summary({ kind: 'campaign', userId: req.user!.id, campaignId: c.id }, range);
      return { ...c, linkCount: c._count.links, conversions: c._count.conversions, clicks: s.clicks, uniqueVisitors: s.uniqueVisitors, totalClicks: s.totalClicks, growthPercent: s.growthPercent };
    }),
  );
  res.json({ items });
});

r.post('/', body(campaignSchema.extend({ linkIds: z.array(z.string()).max(500).optional() })), async (req, res) => {
  const { linkIds, ...data } = req.body;
  if (data.startDate && data.endDate && data.startDate > data.endDate) throw badRequest('Start date must be before end date');
  const c = await prisma.$transaction(async (tx) => {
    const campaign = await tx.campaign.create({ data: { ...data, userId: req.user!.id } });
    if (linkIds?.length) {
      const valid = await tx.shortLink.findMany({ where: { id: { in: linkIds }, userId: req.user!.id }, select: { id: true } });
      await tx.campaignLink.createMany({ data: valid.map((l) => ({ campaignId: campaign.id, linkId: l.id })), skipDuplicates: true });
      await tx.shortLink.updateMany({ where: { id: { in: valid.map((v) => v.id) } }, data: { campaignName: campaign.name } });
    }
    return campaign;
  });
  if (linkIds?.length) await invalidateLinksById(linkIds);
  res.status(201).json({ campaign: c });
});

r.get('/compare', async (req, res) => {
  const q = parseQuery(rangeQuery.extend({ ids: z.string() }), req);
  const ids = q.ids.split(',').filter(Boolean).slice(0, 5);
  if (ids.length < 1) throw badRequest('Select at least one campaign');
  const range = resolveRange(q, req.user!.limits.analyticsRetentionDays);
  const campaigns = await prisma.campaign.findMany({ where: { id: { in: ids }, userId: req.user!.id } });
  const items = await Promise.all(
    campaigns.map(async (c) => {
      const scope: Scope = { kind: 'campaign', userId: req.user!.id, campaignId: c.id };
      const [s, series, conversions] = await Promise.all([
        summary(scope, range),
        timeseries(scope, range, q.interval),
        prisma.conversionEvent.count({ where: { campaignId: c.id, occurredAt: { gte: range.from, lt: new Date(range.to.getTime() + 86_400_000) } } }),
      ]);
      return { id: c.id, name: c.name, summary: s, series, conversions, conversionRate: s.clicks ? Math.round((conversions / s.clicks) * 1000) / 10 : 0 };
    }),
  );
  res.json({ items });
});

r.get('/:id', async (req, res) => {
  const c = await owned(req.user!.id, String(req.params.id));
  const links = await prisma.shortLink.findMany({ where: { campaignLinks: { some: { campaignId: c.id } } }, include: linkInclude, orderBy: { clickCount: 'desc' } });
  const conv = await prisma.conversionEvent.groupBy({ by: ['name'], where: { campaignId: c.id }, _count: { _all: true }, _sum: { value: true } });
  res.json({ campaign: c, links: links.map(serializeLink), conversions: conv.map((x) => ({ name: x.name, count: x._count._all, value: x._sum.value ?? 0 })) });
});

r.patch('/:id', body(campaignSchema.partial()), async (req, res) => {
  const c = await owned(req.user!.id, String(req.params.id));
  const updated = await prisma.campaign.update({ where: { id: c.id }, data: req.body });
  await invalidateLinksById(await campaignLinkIds(c.id)); // UTM / conversion settings are cached with links
  res.json({ campaign: updated });
});

r.delete('/:id', async (req, res) => {
  const c = await owned(req.user!.id, String(req.params.id));
  const ids = await campaignLinkIds(c.id);
  await prisma.campaign.delete({ where: { id: c.id } });
  await invalidateLinksById(ids);
  res.json({ ok: true });
});

r.post('/:id/links', body(z.object({ linkIds: z.array(z.string()).min(1).max(500) })), async (req, res) => {
  const c = await owned(req.user!.id, String(req.params.id));
  const valid = await prisma.shortLink.findMany({ where: { id: { in: req.body.linkIds }, userId: req.user!.id }, select: { id: true } });
  await prisma.campaignLink.createMany({ data: valid.map((l) => ({ campaignId: c.id, linkId: l.id })), skipDuplicates: true });
  await prisma.shortLink.updateMany({ where: { id: { in: valid.map((v) => v.id) }, campaignName: null }, data: { campaignName: c.name } });
  await invalidateLinksById(valid.map((v) => v.id));
  res.json({ added: valid.length });
});

r.delete('/:id/links/:linkId', async (req, res) => {
  const c = await owned(req.user!.id, String(req.params.id));
  await prisma.campaignLink.deleteMany({ where: { campaignId: c.id, linkId: String(req.params.linkId) } });
  await invalidateLinksById([String(req.params.linkId)]);
  res.json({ ok: true });
});

r.get('/:id/export.csv', async (req, res) => {
  if (!req.user!.limits.csvExport) throw badRequest('CSV export is not available on your plan');
  const c = await owned(req.user!.id, String(req.params.id));
  const range = resolveRange(parseQuery(rangeQuery, req), req.user!.limits.analyticsRetentionDays);
  const scope: Scope = { kind: 'campaign', userId: req.user!.id, campaignId: c.id };
  const [s, series, links] = await Promise.all([
    summary(scope, range),
    timeseries(scope, range, 'day'),
    prisma.shortLink.findMany({ where: { campaignLinks: { some: { campaignId: c.id } } }, select: { code: true, title: true, destinationUrl: true, clickCount: true } }),
  ]);
  const rows: unknown[][] = [
    ['campaign', c.name], ['from', s.range.from], ['to', s.range.to], ['clicks', s.clicks], ['estimated_unique_visitors', s.uniqueVisitors], [],
    ['date', 'clicks', 'estimated_unique_visitors', 'qr_scans'], ...series.map((p) => [p.date, p.clicks, p.uniqueVisitors, p.qrScans]), [],
    ['short_code', 'title', 'destination', 'all_time_clicks'], ...links.map((l) => [l.code, l.title, l.destinationUrl, l.clickCount]),
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="campaign-${c.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv"`);
  res.send(toCsv(rows));
});

export default r;
