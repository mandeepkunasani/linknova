import { Router } from 'express';
import { z } from 'zod';
import { env, shortHost } from '../config/env';
import { prisma } from '../lib/prisma';
import { hashIp } from '../lib/crypto';
import { badRequest } from '../lib/errors';
import { body } from '../middleware/validate';
import { rateLimit } from '../middleware/rateLimit';
import { notify } from '../services/notification.service';
import { invalidateLink } from '../services/link-cache.service';

const r = Router();

/** Anyone can report a short link. Repeated reports auto-flag the link for review. */
r.post(
  '/report',
  rateLimit({ name: 'report', windowSeconds: 3600, max: 10 }),
  body(
    z.object({
      url: z.string().trim().min(1).max(2048),
      reason: z.enum(['phishing', 'malware', 'spam', 'scam', 'illegal', 'impersonation', 'other']),
      details: z.string().max(2000).optional(),
      email: z.string().email().max(254).optional().or(z.literal('').transform(() => undefined)),
    }),
  ),
  async (req, res) => {
    let host = '';
    let code = '';
    try {
      const u = new URL(/^https?:\/\//.test(req.body.url) ? req.body.url : `https://${req.body.url}`);
      host = u.host.toLowerCase();
      code = u.pathname.replace(/^\//, '').split('/')[0];
    } catch {
      throw badRequest('Enter the short link you want to report');
    }
    let domainKey: string | null = null;
    if (host === shortHost || host.split(':')[0] === shortHost.split(':')[0]) domainKey = '';
    else {
      const d = await prisma.customDomain.findUnique({ where: { hostname: host.split(':')[0] } });
      domainKey = d?.id ?? null;
    }
    const link = domainKey !== null && code ? await prisma.shortLink.findUnique({ where: { domainKey_code: { domainKey, code } } }) : null;
    await prisma.abuseReport.create({
      data: { linkId: link?.id ?? null, reportedUrl: req.body.url, reason: req.body.reason, details: req.body.details, reporterEmail: req.body.email, reporterIpHash: hashIp(req.ip) },
    });
    if (link) {
      const open = await prisma.abuseReport.count({ where: { linkId: link.id, status: 'OPEN' } });
      if (open >= 3 && link.moderationStatus === 'NONE') {
        await prisma.shortLink.update({ where: { id: link.id }, data: { moderationStatus: 'FLAGGED' } });
        await invalidateLink(link.domainKey, link.code);
        void notify(link.userId, 'link.flagged', 'Link flagged after reports', `/${link.code} received multiple abuse reports and now shows a warning page until reviewed.`);
      }
    }
    res.status(201).json({ ok: true, matched: Boolean(link) });
  },
);

/**
 * Conversion tracking. When a campaign has conversion tracking enabled, redirects append
 * `lnk_cid=<click id>` to the destination; the destination site posts it back here.
 */
r.post(
  '/conversions',
  rateLimit({ name: 'conversion', windowSeconds: 60, max: 60 }),
  body(z.object({ clickId: z.string().min(5).max(64), event: z.string().trim().min(1).max(60).default('conversion'), value: z.number().min(0).max(1e9).optional() })),
  async (req, res) => {
    const click = await prisma.linkClick.findUnique({ where: { id: req.body.clickId }, select: { id: true, linkId: true, occurredAt: true, link: { select: { campaignLinks: { where: { campaign: { conversionTracking: true } }, select: { campaignId: true }, take: 1 } } } } });
    if (!click) throw badRequest('Unknown click id (it may take a few seconds after the click to become available)');
    const campaignId = click.link.campaignLinks[0]?.campaignId;
    if (!campaignId) throw badRequest('Conversion tracking is not enabled for this link');
    if (Date.now() - click.occurredAt.getTime() > 30 * 86_400_000) throw badRequest('Click is older than the 30-day attribution window');
    const dup = await prisma.conversionEvent.findFirst({ where: { clickId: click.id, name: req.body.event } });
    if (dup) return res.json({ ok: true, duplicate: true });
    await prisma.conversionEvent.create({ data: { campaignId, linkId: click.linkId, clickId: click.id, name: req.body.event, value: req.body.value } });
    res.status(201).json({ ok: true });
  },
);

r.get('/config', (_req, res) => res.json({ shortBaseUrl: env.SHORT_BASE_URL, appUrl: env.APP_URL }));

export default r;
