/**
 * Analytics read side. Totals and time series come from the pre-aggregated LinkAnalytics
 * table (fast); breakdowns and hourly traffic come from raw LinkClick rows (bots excluded).
 *
 * "Clicks" = every non-bot redirect. "Unique visitors" = an ESTIMATE based on a salted
 * hash of IP + user agent that rotates daily; the same person on two days or two devices
 * counts twice, and several people behind one NAT with the same browser may count once.
 */
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { badRequest } from '../lib/errors';
import { Prisma } from '../generated/prisma/client';
import type { AuthUser } from '../middleware/auth';

export type Scope =
  | { kind: 'user'; userId: string }
  | { kind: 'link'; userId: string; linkId: string }
  | { kind: 'campaign'; userId: string; campaignId: string }
  | { kind: 'domain'; userId: string; domainId: string }
  | { kind: 'platform' };

export const rangeQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  interval: z.enum(['day', 'week', 'month']).default('day'),
  tz: z.string().max(64).optional(),
});

export interface Range {
  from: Date; // inclusive, 00:00 UTC
  to: Date; // inclusive day, 00:00 UTC
  days: number;
}

const DAY = 86_400_000;
const utcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const ymd = (d: Date) => d.toISOString().slice(0, 10);

export function resolveRange(q: { from?: string; to?: string }, retentionDays: number): Range {
  const today = utcDay(new Date());
  const to = q.to ? new Date(`${q.to}T00:00:00Z`) : today;
  const from = q.from ? new Date(`${q.from}T00:00:00Z`) : new Date(to.getTime() - 29 * DAY);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw badRequest('Invalid date range');
  if (from > to) throw badRequest('"from" must be before "to"');
  const earliest = new Date(today.getTime() - (retentionDays - 1) * DAY);
  const clampedFrom = from < earliest ? earliest : from;
  return { from: clampedFrom, to, days: Math.round((to.getTime() - clampedFrom.getTime()) / DAY) + 1 };
}

function linkWhere(scope: Scope): Prisma.ShortLinkWhereInput {
  switch (scope.kind) {
    case 'user':
      return { userId: scope.userId };
    case 'link':
      return { id: scope.linkId, userId: scope.userId };
    case 'campaign':
      return { userId: scope.userId, campaignLinks: { some: { campaignId: scope.campaignId } } };
    case 'domain':
      return { userId: scope.userId, domainId: scope.domainId };
    case 'platform':
      return {};
  }
}

function scopeSql(scope: Scope) {
  switch (scope.kind) {
    case 'user':
      return Prisma.sql`l."userId" = ${scope.userId}`;
    case 'link':
      return Prisma.sql`l."userId" = ${scope.userId} AND l.id = ${scope.linkId}`;
    case 'campaign':
      return Prisma.sql`l."userId" = ${scope.userId} AND EXISTS (SELECT 1 FROM "CampaignLink" cl WHERE cl."linkId" = l.id AND cl."campaignId" = ${scope.campaignId})`;
    case 'domain':
      return Prisma.sql`l."userId" = ${scope.userId} AND l."domainId" = ${scope.domainId}`;
    case 'platform':
      return Prisma.sql`TRUE`;
  }
}

async function sumDaily(scope: Scope, from: Date, to: Date) {
  const agg = await prisma.linkAnalytics.aggregate({
    where: { link: linkWhere(scope), date: { gte: from, lte: to } },
    _sum: { clicks: true, uniqueVisitors: true, qrScans: true },
  });
  return { clicks: agg._sum.clicks ?? 0, uniqueVisitors: agg._sum.uniqueVisitors ?? 0, qrScans: agg._sum.qrScans ?? 0 };
}

export async function summary(scope: Scope, range: Range) {
  const lw = linkWhere(scope);
  const now = new Date();
  const [totalLinks, activeLinks, expiredLinks, allTime, current] = await Promise.all([
    prisma.shortLink.count({ where: lw }),
    prisma.shortLink.count({
      where: { ...lw, isActive: true, moderationStatus: { not: 'BLOCKED' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }], AND: [{ OR: [{ activatesAt: null }, { activatesAt: { lte: now } }] }] },
    }),
    prisma.shortLink.count({ where: { ...lw, expiresAt: { lte: now } } }),
    prisma.shortLink.aggregate({ where: lw, _sum: { clickCount: true, qrScanCount: true } }),
    sumDaily(scope, range.from, range.to),
  ]);
  const prevTo = new Date(range.from.getTime() - DAY);
  const prevFrom = new Date(prevTo.getTime() - (range.days - 1) * DAY);
  const previous = await sumDaily(scope, prevFrom, prevTo);
  const growth = previous.clicks === 0 ? (current.clicks > 0 ? null : 0) : ((current.clicks - previous.clicks) / previous.clicks) * 100;
  const totalClicks = allTime._sum.clickCount ?? 0;
  return {
    range: { from: ymd(range.from), to: ymd(range.to), days: range.days },
    totalLinks,
    activeLinks,
    expiredLinks,
    totalClicks,
    totalQrScans: allTime._sum.qrScanCount ?? 0,
    clicks: current.clicks,
    uniqueVisitors: current.uniqueVisitors,
    qrScans: current.qrScans,
    previousClicks: previous.clicks,
    growthPercent: growth === null ? null : Math.round(growth * 10) / 10,
    avgClicksPerLink: totalLinks ? Math.round((totalClicks / totalLinks) * 10) / 10 : 0,
    uniqueVisitorsNote: 'Estimated: counted once per link per day using a salted, daily-rotating hash. Not a count of people.',
  };
}

function bucketKey(d: Date, interval: 'day' | 'week' | 'month') {
  if (interval === 'day') return ymd(d);
  if (interval === 'month') return ymd(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
  const dow = (d.getUTCDay() + 6) % 7; // Monday-based weeks
  return ymd(new Date(d.getTime() - dow * DAY));
}

export async function timeseries(scope: Scope, range: Range, interval: 'day' | 'week' | 'month') {
  const rows = await prisma.linkAnalytics.groupBy({
    by: ['date'],
    where: { link: linkWhere(scope), date: { gte: range.from, lte: range.to } },
    _sum: { clicks: true, uniqueVisitors: true, qrScans: true },
  });
  const byDay = new Map(rows.map((r) => [ymd(r.date), r._sum]));
  const buckets = new Map<string, { date: string; clicks: number; uniqueVisitors: number; qrScans: number }>();
  for (let t = range.from.getTime(); t <= range.to.getTime(); t += DAY) {
    const d = new Date(t);
    const k = bucketKey(d, interval);
    const b = buckets.get(k) ?? { date: k, clicks: 0, uniqueVisitors: 0, qrScans: 0 };
    const s = byDay.get(ymd(d));
    if (s) {
      b.clicks += s.clicks ?? 0;
      b.uniqueVisitors += s.uniqueVisitors ?? 0;
      b.qrScans += s.qrScans ?? 0;
    }
    buckets.set(k, b);
  }
  return [...buckets.values()];
}

function validTz(tz?: string) {
  if (!tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

export async function hourly(scope: Scope, range: Range, tz?: string) {
  const zone = validTz(tz);
  const end = new Date(range.to.getTime() + DAY);
  const rows = await prisma.$queryRaw<{ hour: number; clicks: bigint }[]>`
    SELECT EXTRACT(HOUR FROM (c."occurredAt" AT TIME ZONE 'UTC') AT TIME ZONE ${zone})::int AS hour, COUNT(*)::bigint AS clicks
    FROM "LinkClick" c JOIN "ShortLink" l ON l.id = c."linkId"
    WHERE ${scopeSql(scope)} AND c."isBot" = false AND c."occurredAt" >= ${range.from} AND c."occurredAt" < ${end}
    GROUP BY 1 ORDER BY 1`;
  const map = new Map(rows.map((r) => [r.hour, Number(r.clicks)]));
  return Array.from({ length: 24 }, (_, h) => ({ hour: h, clicks: map.get(h) ?? 0 }));
}

export const DIMENSIONS = {
  country: 'country',
  region: 'region',
  city: 'city',
  device: 'deviceType',
  browser: 'browser',
  os: 'os',
  referrer: 'referrerSource',
  referrerDomain: 'referrer',
  source: 'source',
} as const;
export type Dimension = keyof typeof DIMENSIONS;

export async function breakdown(scope: Scope, range: Range, dim: Dimension, limit = 20) {
  const col = Prisma.raw(`c."${DIMENSIONS[dim]}"`); // whitelisted column name
  const end = new Date(range.to.getTime() + DAY);
  const rows = await prisma.$queryRaw<{ label: string | null; clicks: bigint; uniques: bigint }[]>`
    SELECT ${col}::text AS label, COUNT(*)::bigint AS clicks, COUNT(*) FILTER (WHERE c."isUnique")::bigint AS uniques
    FROM "LinkClick" c JOIN "ShortLink" l ON l.id = c."linkId"
    WHERE ${scopeSql(scope)} AND c."isBot" = false AND c."occurredAt" >= ${range.from} AND c."occurredAt" < ${end}
    GROUP BY 1 ORDER BY 2 DESC LIMIT ${limit}`;
  const total = rows.reduce((s, r) => s + Number(r.clicks), 0);
  return rows.map((r) => ({
    label: r.label ?? 'Unknown',
    clicks: Number(r.clicks),
    uniqueVisitors: Number(r.uniques),
    share: total ? Math.round((Number(r.clicks) / total) * 1000) / 10 : 0,
  }));
}

export async function topLinks(scope: Scope, range: Range, limit = 10) {
  const rows = await prisma.linkAnalytics.groupBy({
    by: ['linkId'],
    where: { link: linkWhere(scope), date: { gte: range.from, lte: range.to } },
    _sum: { clicks: true, uniqueVisitors: true },
    orderBy: { _sum: { clicks: 'desc' } },
    take: limit,
  });
  const links = await prisma.shortLink.findMany({
    where: { id: { in: rows.map((r) => r.linkId) } },
    select: { id: true, code: true, title: true, destinationUrl: true, domain: { select: { hostname: true } } },
  });
  const byId = new Map(links.map((l) => [l.id, l]));
  return rows
    .filter((r) => byId.has(r.linkId))
    .map((r) => {
      const l = byId.get(r.linkId)!;
      return { id: l.id, code: l.code, title: l.title, destinationUrl: l.destinationUrl, domain: l.domain?.hostname ?? null, clicks: r._sum.clicks ?? 0, uniqueVisitors: r._sum.uniqueVisitors ?? 0 };
    });
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  // Neutralise spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';

export async function exportCsv(scope: Scope, range: Range) {
  const rows = await prisma.linkAnalytics.findMany({
    where: { link: linkWhere(scope), date: { gte: range.from, lte: range.to } },
    include: { link: { select: { code: true, title: true, destinationUrl: true, campaignName: true } } },
    orderBy: [{ date: 'asc' }, { linkId: 'asc' }],
  });
  const out: unknown[][] = [['date', 'short_code', 'title', 'destination', 'campaign', 'clicks', 'estimated_unique_visitors', 'qr_scans']];
  for (const r of rows) out.push([ymd(r.date), r.link.code, r.link.title, r.link.destinationUrl, r.link.campaignName, r.clicks, r.uniqueVisitors, r.qrScans]);
  return toCsv(out);
}

/** Applies plan rules: basic analytics may only use day/week/month series and summaries. */
export function assertAdvanced(user: AuthUser) {
  return user.limits.advancedAnalytics;
}
