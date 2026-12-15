/**
 * Asynchronous click ingestion.
 * The redirect handler pushes a small, already-anonymised event onto a queue (Redis list)
 * and returns immediately. A background worker drains the queue in batches, writes LinkClick
 * rows and updates the daily LinkAnalytics aggregates + link counters in one transaction.
 * Any failure here is logged and never affects the redirect.
 */
import type { Request } from 'express';
import UAParser from 'ua-parser-js';
import { kv } from '../lib/kv';
import { prisma } from '../lib/prisma';
import { dailyVisitorHash, randomToken } from '../lib/crypto';
import { logger } from '../lib/logger';
import type { ClickSource, DeviceType } from '../generated/prisma/client';

const QUEUE = 'q:clicks';
const BATCH = 500;

export interface ClickEvent {
  id: string;
  linkId: string;
  qrCodeId: string | null;
  source: ClickSource;
  ts: string;
  visitorHash: string;
  country: string | null;
  region: string | null;
  city: string | null;
  deviceType: DeviceType;
  browser: string | null;
  os: string | null;
  referrer: string | null;
  referrerSource: string;
  isBot: boolean;
}

const BOT_RE = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|whatsapp|telegrambot|discordbot|slackbot|curl|wget|python-requests|httpclient|headless|lighthouse/i;

export function classifyReferrer(ref: string | undefined): { referrer: string | null; source: string } {
  if (!ref) return { referrer: null, source: 'Direct' };
  let host: string;
  try {
    host = new URL(ref).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return { referrer: null, source: 'Direct' };
  }
  const map: [RegExp, string][] = [
    [/(^|\.)google\./, 'Google'],
    [/(^|\.)bing\.com$/, 'Bing'],
    [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
    [/(^|\.)instagram\.com$|^l\.instagram\.com$/, 'Instagram'],
    [/(^|\.)facebook\.com$|^fb\.me$|^l\.facebook\.com$|^lm\.facebook\.com$/, 'Facebook'],
    [/(^|\.)(twitter\.com|x\.com|t\.co)$/, 'X / Twitter'],
    [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'LinkedIn'],
    [/(^|\.)youtube\.com$|^youtu\.be$/, 'YouTube'],
    [/(^|\.)reddit\.com$/, 'Reddit'],
    [/(^|\.)whatsapp\.com$|^wa\.me$/, 'WhatsApp'],
    [/(^|\.)t\.me$|telegram\.org$/, 'Telegram'],
  ];
  for (const [re, name] of map) if (re.test(host)) return { referrer: host, source: name };
  return { referrer: host, source: 'Other' };
}

function header(req: Request, name: string) {
  const v = req.headers[name];
  const s = Array.isArray(v) ? v[0] : v;
  return s && s !== 'XX' && s !== 'T1' ? decodeURIComponent(s).slice(0, 80) : null;
}

/**
 * Geo comes from edge/CDN headers (Cloudflare `CF-IPCountry`, Vercel `X-Vercel-IP-*`,
 * or generic `X-Geo-*` set by your proxy). No third-party IP lookup is performed.
 */
function geoFromHeaders(req: Request) {
  return {
    country: header(req, 'cf-ipcountry') ?? header(req, 'x-vercel-ip-country') ?? header(req, 'x-geo-country'),
    region: header(req, 'cf-region') ?? header(req, 'x-vercel-ip-country-region') ?? header(req, 'x-geo-region'),
    city: header(req, 'cf-ipcity') ?? header(req, 'x-vercel-ip-city') ?? header(req, 'x-geo-city'),
  };
}

export function buildClickEvent(req: Request, linkId: string, qrCodeId: string | null): ClickEvent {
  const ua = (req.headers['user-agent'] ?? '').slice(0, 512);
  const parsed = new UAParser(ua).getResult();
  const isBot = !ua || BOT_RE.test(ua);
  let deviceType: DeviceType = 'DESKTOP';
  if (isBot) deviceType = 'BOT';
  else if (parsed.device.type === 'mobile') deviceType = 'MOBILE';
  else if (parsed.device.type === 'tablet') deviceType = 'TABLET';
  else if (parsed.device.type && !['console', 'smarttv'].includes(parsed.device.type)) deviceType = 'OTHER';
  const { referrer, source } = classifyReferrer(req.headers.referer);
  return {
    id: `c${randomToken(15)}`,
    linkId,
    qrCodeId,
    source: qrCodeId ? 'QR' : 'LINK',
    ts: new Date().toISOString(),
    visitorHash: dailyVisitorHash(req.ip ?? '', ua, linkId),
    ...geoFromHeaders(req),
    deviceType,
    browser: parsed.browser.name ?? null,
    os: parsed.os.name ?? null,
    referrer,
    referrerSource: qrCodeId ? 'QR code' : source,
    isBot,
  };
}

export async function enqueueClick(event: ClickEvent) {
  try {
    await kv.pushQueue(QUEUE, JSON.stringify(event));
  } catch (e) {
    logger.warn('click enqueue failed', { error: (e as Error).message });
  }
}

const dayOf = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);

/** Drains one batch. Returns number of events processed. */
export async function processClickBatch(): Promise<number> {
  const raw = await kv.popQueue(QUEUE, BATCH);
  if (!raw.length) return 0;
  const events = raw.map((r) => JSON.parse(r) as ClickEvent);

  // Unique-visitor estimation: first time a daily visitor hash is seen for a link that day.
  const seenInBatch = new Set<string>();
  const uniqueFlags: boolean[] = [];
  for (const e of events) {
    if (e.isBot) {
      uniqueFlags.push(false);
      continue;
    }
    const k = `uv:${e.linkId}:${e.ts.slice(0, 10)}:${e.visitorHash}`;
    if (seenInBatch.has(k)) {
      uniqueFlags.push(false);
      continue;
    }
    seenInBatch.add(k);
    try {
      uniqueFlags.push(await kv.setNx(k, '1', 60 * 60 * 26));
    } catch {
      uniqueFlags.push(false);
    }
  }

  // Links may have been deleted since the click — drop those events.
  const existing = new Set((await prisma.shortLink.findMany({ where: { id: { in: [...new Set(events.map((e) => e.linkId))] } }, select: { id: true } })).map((l) => l.id));

  // A QR id is only honoured if it really belongs to the clicked link; otherwise it is a normal click.
  const qrIds = [...new Set(events.map((e) => e.qrCodeId).filter((x): x is string => Boolean(x)))];
  const qrRows = await prisma.qRCode.findMany({ where: { id: { in: qrIds } }, select: { id: true, linkId: true } });
  const qrLink = new Map(qrRows.map((q) => [q.id, q.linkId]));
  for (const e of events) {
    if (e.qrCodeId && qrLink.get(e.qrCodeId) !== e.linkId) {
      e.qrCodeId = null;
      e.source = 'LINK';
      if (e.referrerSource === 'QR code') e.referrerSource = 'Direct';
    }
  }

  type Agg = { linkId: string; date: Date; clicks: number; uniques: number; qr: number; last: Date };
  const aggs = new Map<string, Agg>();
  const linkTotals = new Map<string, { clicks: number; qr: number; last: Date }>();
  const qrTotals = new Map<string, number>();
  const rows = events
    .map((e, i) => ({ e, unique: uniqueFlags[i] }))
    .filter(({ e }) => existing.has(e.linkId));

  for (const { e, unique } of rows) {
    if (e.isBot) continue; // bots are stored for transparency but not counted
    const date = dayOf(e.ts);
    const k = `${e.linkId}|${date.toISOString()}`;
    const a = aggs.get(k) ?? { linkId: e.linkId, date, clicks: 0, uniques: 0, qr: 0, last: new Date(e.ts) };
    a.clicks++;
    if (unique) a.uniques++;
    if (e.source === 'QR') a.qr++;
    aggs.set(k, a);
    const t = linkTotals.get(e.linkId) ?? { clicks: 0, qr: 0, last: new Date(0) };
    t.clicks++;
    if (e.source === 'QR') t.qr++;
    if (new Date(e.ts) > t.last) t.last = new Date(e.ts);
    linkTotals.set(e.linkId, t);
    if (e.qrCodeId) qrTotals.set(e.qrCodeId, (qrTotals.get(e.qrCodeId) ?? 0) + 1);
  }



  try {
  await prisma.$transaction(async (tx) => {
    await tx.linkClick.createMany({
      skipDuplicates: true,
      data: rows.map(({ e, unique }) => ({
        id: e.id,
        linkId: e.linkId,
        qrCodeId: e.qrCodeId,
        source: e.source,
        occurredAt: new Date(e.ts),
        visitorHash: e.visitorHash,
        isUnique: unique,
        country: e.country,
        region: e.region,
        city: e.city,
        deviceType: e.deviceType,
        browser: e.browser,
        os: e.os,
        referrer: e.referrer,
        referrerSource: e.referrerSource,
        isBot: e.isBot,
      })),
    });
    for (const a of aggs.values()) {
      await tx.linkAnalytics.upsert({
        where: { linkId_date: { linkId: a.linkId, date: a.date } },
        create: { linkId: a.linkId, date: a.date, clicks: a.clicks, uniqueVisitors: a.uniques, qrScans: a.qr },
        update: { clicks: { increment: a.clicks }, uniqueVisitors: { increment: a.uniques }, qrScans: { increment: a.qr } },
      });
    }
    for (const [linkId, t] of linkTotals) {
      await tx.shortLink.update({ where: { id: linkId }, data: { clickCount: { increment: t.clicks }, qrScanCount: { increment: t.qr }, lastClickedAt: t.last } });
    }
    for (const [qrId, n] of qrTotals) await tx.qRCode.update({ where: { id: qrId }, data: { scanCount: { increment: n } } });
  });
  } catch (err) {
    // Re-queue up to 3 times so a transient DB failure does not lose analytics.
    const retry = events.filter((e) => ((e as ClickEvent & { retries?: number }).retries ?? 0) < 3);
    await Promise.all(retry.map((e) => kv.pushQueue(QUEUE, JSON.stringify({ ...e, retries: ((e as ClickEvent & { retries?: number }).retries ?? 0) + 1 }))));
    throw err;
  }
  return events.length;
}

/** Drains the queue completely (used by tests and graceful shutdown). */
export async function flushClickQueue() {
  let total = 0;
  for (;;) {
    const n = await processClickBatch();
    total += n;
    if (n === 0) return total;
  }
}

export const clickQueueLength = () => kv.queueLength(QUEUE);

let timer: NodeJS.Timeout | null = null;
let running = false;
export function startClickWorker(intervalMs = 1000) {
  if (timer) return;
  timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await flushClickQueue();
    } catch (e) {
      logger.error('click worker batch failed', { error: (e as Error).message });
    } finally {
      running = false;
    }
  }, intervalMs);
}
export function stopClickWorker() {
  if (timer) clearInterval(timer);
  timer = null;
}
