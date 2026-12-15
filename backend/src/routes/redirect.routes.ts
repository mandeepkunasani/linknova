/**
 * Redirect engine.
 * 1. extract code  2. resolve domain (Host header)  3. look up link (Redis → indexed DB)
 * 4. check active / moderation / schedule / expiry  5. password gate  6. enqueue analytics (async)
 * 7. redirect with the link's configured 301/302.
 * Destinations always come from the database — never from the request — so there is no open redirect.
 */
import crypto from 'node:crypto';
import express, { Router, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { env, isProd, shortHost, apiHost } from '../config/env';
import { prisma } from '../lib/prisma';
import { kv } from '../lib/kv';
import { logger } from '../lib/logger';
import { pages } from '../views/pages';
import { rateLimit } from '../middleware/rateLimit';
import { getLinkForRedirect, type CachedLink } from '../services/link-cache.service';
import { buildClickEvent, enqueueClick } from '../services/click-queue.service';

const r = Router();
const CODE_RE = /^[A-Za-z0-9_-]{1,64}$/;
const QR_RE = /^[a-z0-9]{20,32}$/;

/** Maps the Host header to a domainKey ("" = default domain). Returns null for unknown hosts. */
export async function resolveDomainKey(req: Request): Promise<string | null> {
  const hostWithPort = (req.headers.host ?? '').toLowerCase();
  const host = hostWithPort.split(':')[0];
  if (!host || hostWithPort === shortHost || hostWithPort === apiHost || host === shortHost.split(':')[0] || host === apiHost.split(':')[0]) return '';
  // Local development convenience: loopback addresses behave like the default domain.
  if (!isProd && ['127.0.0.1', '[::1]', '::1'].includes(host.replace(/:\d+$/, ''))) return '';
  const ck = `dom:${host}`;
  try {
    const hit = await kv.get(ck);
    if (hit !== null) return hit === '-' ? null : hit;
  } catch {
    /* ignore */
  }
  const d = await prisma.customDomain.findUnique({ where: { hostname: host }, select: { id: true, status: true } });
  const val = d && d.status === 'VERIFIED' ? d.id : null;
  try {
    await kv.set(ck, val ?? '-', 120);
  } catch {
    /* ignore */
  }
  return val;
}

const unlockCookie = (link: CachedLink) => `ln_u_${link.id}`;
const unlockValue = (link: CachedLink) => crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update(`${link.id}:${link.passwordHash}`).digest('base64url');

function finalDestination(link: CachedLink, clickId: string) {
  const url = new URL(link.destinationUrl);
  for (const [k, v] of Object.entries(link.utm)) if (!url.searchParams.has(k)) url.searchParams.set(k, v);
  if (link.conversionCampaignId) url.searchParams.set('lnk_cid', clickId);
  return url.toString();
}

async function go(req: Request, res: Response, link: CachedLink, forceTemporary = false) {
  const qr = typeof req.query.qr === 'string' && QR_RE.test(req.query.qr) ? req.query.qr : null;
  let clickId = '';
  try {
    const event = buildClickEvent(req, link.id, qr);
    clickId = event.id;
    void enqueueClick(event); // fire-and-forget: analytics must never break a valid redirect
  } catch (e) {
    logger.warn('click capture failed', { error: (e as Error).message });
  }
  res.setHeader('Cache-Control', 'private, no-store'); // so every visit reaches us and counts
  res.setHeader('Referrer-Policy', 'unsafe-url');
  res.redirect(forceTemporary ? 302 : link.redirectType === 301 ? 301 : 302, finalDestination(link, clickId));
}

type Gate = { ok: true; link: CachedLink } | { ok: false };

async function gate(req: Request, res: Response): Promise<Gate> {
  const code = String(req.params.code);
  const fullUrl = `${req.protocol}://${req.headers.host}/${code}`;
  if (!CODE_RE.test(code)) {
    res.status(404).type('html').send(pages.notFound(fullUrl));
    return { ok: false };
  }
  const domainKey = await resolveDomainKey(req);
  if (domainKey === null) {
    res.status(404).type('html').send(pages.unknownDomain());
    return { ok: false };
  }
  const link = await getLinkForRedirect(domainKey, code);
  const now = Date.now();
  if (!link || link.ownerSuspended) res.status(404).type('html').send(pages.notFound(fullUrl));
  else if (link.moderationStatus === 'BLOCKED') res.status(451).type('html').send(pages.blocked(fullUrl));
  else if (!link.isActive) res.status(410).type('html').send(pages.disabled(fullUrl));
  else if (link.expiresAt && new Date(link.expiresAt).getTime() <= now) res.status(410).type('html').send(pages.expired(fullUrl));
  else if (link.activatesAt && new Date(link.activatesAt).getTime() > now) res.status(404).type('html').send(pages.scheduled(fullUrl, link.activatesAt));
  else return { ok: true, link };
  return { ok: false };
}

r.get('/:code', async (req, res) => {
  const g = await gate(req, res);
  if (!g.ok) return;
  const link = g.link;
  const fullUrl = `${req.protocol}://${req.headers.host}/${String(req.params.code)}`;
  if (link.passwordHash && req.cookies?.[unlockCookie(link)] !== unlockValue(link)) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(401).type('html').send(pages.password(fullUrl, `/${req.params.code}/unlock${req.query.qr ? `?qr=${encodeURIComponent(String(req.query.qr))}` : ''}`));
  }
  if (link.moderationStatus === 'FLAGGED' && req.query.confirm !== '1') {
    const params = new URLSearchParams({ confirm: '1' });
    if (typeof req.query.qr === 'string') params.set('qr', req.query.qr);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).type('html').send(pages.warning(fullUrl, link.destinationUrl, `/${req.params.code}?${params}`));
  }
  await go(req, res, link, Boolean(link.passwordHash));
});

r.post(
  '/:code/unlock',
  express.urlencoded({ extended: false, limit: '4kb' }),
  rateLimit({ name: 'unlock', windowSeconds: 60, max: 10, key: (req) => `${req.ip}:${req.params.code}` }),
  async (req, res) => {
    const g = await gate(req, res);
    if (!g.ok) return;
    const link = g.link;
    const action = `/${req.params.code}/unlock${req.query.qr ? `?qr=${encodeURIComponent(String(req.query.qr))}` : ''}`;
    if (!link.passwordHash) return go(req, res, link);
    const pw = typeof req.body?.password === 'string' ? req.body.password.slice(0, 200) : '';
    if (!pw || !(await bcrypt.compare(pw, link.passwordHash))) {
      return res.status(401).type('html').send(pages.password('', action, 'Incorrect password. Please try again.'));
    }
    res.cookie(unlockCookie(link), unlockValue(link), { httpOnly: true, sameSite: 'lax', secure: env.COOKIE_SECURE, maxAge: 60 * 60 * 1000, path: `/${req.params.code}` });
    if (link.moderationStatus === 'FLAGGED') {
      return res.status(200).type('html').send(pages.warning('', link.destinationUrl, `/${req.params.code}?confirm=1${req.query.qr ? `&qr=${encodeURIComponent(String(req.query.qr))}` : ''}`));
    }
    await go(req, res, link, true);
  },
);

export default r;
