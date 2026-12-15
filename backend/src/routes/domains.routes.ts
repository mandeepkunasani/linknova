import { Router } from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import { z } from 'zod';
import { env, isProd, shortHost, apiHost, appHost } from '../config/env';
import { prisma } from '../lib/prisma';
import { kv } from '../lib/kv';
import { randomToken } from '../lib/crypto';
import { badRequest, conflict, notFound, planLimit } from '../lib/errors';
import { body } from '../middleware/validate';
import { requireAuth } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { notify } from '../services/notification.service';
import { audit } from '../services/audit.service';

const r = Router();
r.use(requireAuth);

const HOST_RE = /^(?=.{4,253}$)(?!-)([a-z0-9-]{1,63}(?<!-)\.)+[a-z]{2,63}$/;
const DEV_SUFFIXES = ['.localhost', '.test'];
const isDevHost = (h: string) => DEV_SUFFIXES.some((s) => h.endsWith(s));
const ownHosts = () => [shortHost, apiHost, appHost].map((h) => h.split(':')[0]);

const TXT_NAME = (host: string) => `_linknova.${host}`;
const TXT_VALUE = (token: string) => `linknova-verify=${token}`;
const target = () => new URL(env.SHORT_BASE_URL).hostname;

function instructions(d: { hostname: string; verificationToken: string }) {
  return {
    txt: { type: 'TXT', name: TXT_NAME(d.hostname), value: TXT_VALUE(d.verificationToken) },
    cname: { type: 'CNAME', name: d.hostname, value: target(), note: 'Points traffic at LinkNova. For an apex domain use ALIAS/ANAME/flattened CNAME, or an A record to your host’s IP.' },
    hosting: 'Your hosting provider must also accept this hostname and serve TLS for it (e.g. add it as a custom domain on Render). DNS alone is not enough.',
  };
}

const serialize = (d: Awaited<ReturnType<typeof prisma.customDomain.findFirstOrThrow>> & { _count?: { links: number } }) => ({
  id: d.id, hostname: d.hostname, status: d.status, verifiedAt: d.verifiedAt, lastCheckedAt: d.lastCheckedAt, lastError: d.lastError, createdAt: d.createdAt,
  linkCount: d._count?.links ?? 0, instructions: instructions(d), devDomain: isDevHost(d.hostname),
});

r.get('/', async (req, res) => {
  const items = await prisma.customDomain.findMany({ where: { userId: req.user!.id }, include: { _count: { select: { links: true } } }, orderBy: { createdAt: 'desc' } });
  res.json({ items: items.map(serialize), limit: req.user!.limits.customDomains, devDomainsAllowed: !isProd });
});

r.post('/', body(z.object({ hostname: z.string().trim().toLowerCase().max(253) })), async (req, res) => {
  const limit = req.user!.limits.customDomains;
  if (limit < 1) throw planLimit(`Custom domains are available on the Business plan`, { feature: 'customDomains' });
  const hostname = req.body.hostname.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.$/, '');
  if (net.isIP(hostname) || !HOST_RE.test(hostname)) throw badRequest('Enter a valid domain name, e.g. go.yourbrand.com');
  if (ownHosts().includes(hostname)) throw badRequest('That domain is reserved');
  if (isProd && isDevHost(hostname)) throw badRequest('Development domains cannot be used in production');
  const count = await prisma.customDomain.count({ where: { userId: req.user!.id } });
  if (count >= limit) throw planLimit(`Your plan allows ${limit} custom domains`, { feature: 'customDomains' });
  if (await prisma.customDomain.findUnique({ where: { hostname } })) throw conflict('That domain is already connected to a LinkNova account');
  const d = await prisma.customDomain.create({ data: { userId: req.user!.id, hostname, verificationToken: randomToken(18) } });
  await audit(req, 'domain.added', { entityType: 'CustomDomain', entityId: d.id, metadata: { hostname } });
  res.status(201).json({ domain: serialize(d) });
});

r.post('/:id/verify', rateLimit({ name: 'domain-verify', windowSeconds: 60, max: 10, key: (req) => req.user!.id }), async (req, res) => {
  const d = await prisma.customDomain.findFirst({ where: { id: String(req.params.id), userId: req.user!.id } });
  if (!d) throw notFound('Domain not found');
  let ok = false;
  let error: string | null = null;
  if (!isProd && isDevHost(d.hostname)) {
    ok = true; // local development: *.localhost resolves to 127.0.0.1, so no DNS record is possible
  } else {
    try {
      const records = (await dns.resolveTxt(TXT_NAME(d.hostname))).map((parts) => parts.join(''));
      ok = records.includes(TXT_VALUE(d.verificationToken));
      if (!ok) error = `TXT record found but value does not match (found: ${records.slice(0, 3).join(', ') || 'none'})`;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      error = code === 'ENOTFOUND' || code === 'ENODATA' ? `No TXT record found at ${TXT_NAME(d.hostname)} yet. DNS changes can take a while to propagate.` : `DNS lookup failed (${code ?? 'error'})`;
    }
  }
  const updated = await prisma.customDomain.update({
    where: { id: d.id },
    data: { status: ok ? 'VERIFIED' : d.status === 'VERIFIED' ? 'VERIFIED' : 'FAILED', verifiedAt: ok ? d.verifiedAt ?? new Date() : d.verifiedAt, lastCheckedAt: new Date(), lastError: ok ? null : error },
  });
  await kv.del(`dom:${d.hostname}`);
  if (ok && d.status !== 'VERIFIED') void notify(req.user!.id, 'domain.verified', 'Domain verified', `${d.hostname} is verified. Remember to also add it to your hosting provider so TLS works.`);
  res.json({ domain: serialize(updated), verified: ok, error });
});

r.delete('/:id', async (req, res) => {
  const d = await prisma.customDomain.findFirst({ where: { id: String(req.params.id), userId: req.user!.id }, include: { _count: { select: { links: true } } } });
  if (!d) throw notFound('Domain not found');
  if (d._count.links > 0) throw badRequest(`Remove or delete the ${d._count.links} link(s) using this domain first`);
  await prisma.customDomain.delete({ where: { id: d.id } });
  await kv.del(`dom:${d.hostname}`);
  res.json({ ok: true });
});

export default r;
