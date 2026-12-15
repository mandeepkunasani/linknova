import { Router } from 'express';
import { z } from 'zod';
import sharp from 'sharp';
import { prisma } from '../lib/prisma';
import { badRequest, notFound, planLimit } from '../lib/errors';
import { storeImage } from '../lib/storage';
import { body, parseQuery } from '../middleware/validate';
import { requireAuth } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { contrastRatio, qrOptionsSchema, qrTarget, renderPng, renderSvg, type QrOptions } from '../services/qr.service';
import { shortUrl } from '../services/link.service';
import { randomCode } from '../lib/crypto';
import type { Prisma } from '../generated/prisma/client';

const r = Router();
r.use(requireAuth);

const include = { link: { select: { id: true, code: true, title: true, destinationUrl: true, domain: { select: { hostname: true } } } } } as const;
type QrRow = Prisma.QRCodeGetPayload<{ include: typeof include }>;
const serialize = (q: QrRow) => ({
  id: q.id, name: q.name, fgColor: q.fgColor, bgColor: q.bgColor, size: q.size, margin: q.margin, errorCorrection: q.errorCorrection,
  logoUrl: q.logoUrl, scanCount: q.scanCount, createdAt: q.createdAt, updatedAt: q.updatedAt,
  link: { id: q.link.id, code: q.link.code, title: q.link.title, destinationUrl: q.link.destinationUrl, shortUrl: shortUrl(q.link) },
  encodedUrl: qrTarget(shortUrl(q.link), q.id),
});

function checkOptions(o: QrOptions, user: Express.Request['user']) {
  if (o.logoUrl && !user!.limits.qrLogos) throw planLimit(`QR logos are available on Pro and Business plans`, { feature: 'qrLogos' });
  if (contrastRatio(o.fgColor, o.bgColor) < 3) throw badRequest('Foreground and background colors need more contrast to scan reliably (minimum 3:1)');
}

r.get('/', async (req, res) => {
  const { linkId } = parseQuery(z.object({ linkId: z.string().optional() }), req);
  const items = await prisma.qRCode.findMany({ where: { userId: req.user!.id, ...(linkId ? { linkId } : {}) }, include, orderBy: { createdAt: 'desc' } });
  res.json({ items: items.map(serialize), limit: req.user!.limits.maxQrCodes });
});

r.post('/', body(qrOptionsSchema.extend({ linkId: z.string(), name: z.string().trim().min(1).max(100) })), async (req, res) => {
  const { linkId, name, ...opts } = req.body;
  checkOptions(opts, req.user);
  const link = await prisma.shortLink.findFirst({ where: { id: linkId, userId: req.user!.id } });
  if (!link) throw notFound('Link not found');
  const count = await prisma.qRCode.count({ where: { userId: req.user!.id } });
  if (count >= req.user!.limits.maxQrCodes) throw planLimit(`Your plan allows ${req.user!.limits.maxQrCodes} saved QR codes`, { feature: 'maxQrCodes' });
  const qr = await prisma.qRCode.create({ data: { userId: req.user!.id, linkId, name, ...opts, logoUrl: opts.logoUrl ?? null }, include });
  res.status(201).json({ qr: serialize(qr) });
});

r.patch('/:id', body(qrOptionsSchema.partial().extend({ name: z.string().trim().min(1).max(100).optional() })), async (req, res) => {
  const existing = await prisma.qRCode.findFirst({ where: { id: String(req.params.id), userId: req.user!.id } });
  if (!existing) throw notFound('QR code not found');
  const merged = qrOptionsSchema.parse({ ...existing, ...req.body });
  checkOptions(merged, req.user);
  const qr = await prisma.qRCode.update({ where: { id: existing.id }, data: req.body, include });
  res.json({ qr: serialize(qr) });
});

r.delete('/:id', async (req, res) => {
  const n = await prisma.qRCode.deleteMany({ where: { id: String(req.params.id), userId: req.user!.id } });
  if (!n.count) throw notFound('QR code not found');
  res.json({ ok: true });
});

r.get('/:id/download', async (req, res) => {
  const { format } = parseQuery(z.object({ format: z.enum(['png', 'svg']).default('png') }), req);
  const qr = await prisma.qRCode.findFirst({ where: { id: String(req.params.id), userId: req.user!.id }, include });
  if (!qr) throw notFound('QR code not found');
  const text = qrTarget(shortUrl(qr.link), qr.id);
  const opts = qrOptionsSchema.parse(qr);
  const fname = `${qr.name.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() || 'qr'}.${format}`;
  res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
  if (format === 'svg') res.type('image/svg+xml').send(await renderSvg(text, opts));
  else res.type('image/png').send(await renderPng(text, opts));
});

/** Live preview while designing (not saved). */
r.post('/preview', rateLimit({ name: 'qr-preview', windowSeconds: 60, max: 120, key: (req) => req.user!.id }), body(qrOptionsSchema.extend({ linkId: z.string(), format: z.enum(['png', 'svg']).default('png') })), async (req, res) => {
  const { linkId, format, ...opts } = req.body;
  checkOptions(opts, req.user);
  const link = await prisma.shortLink.findFirst({ where: { id: linkId, userId: req.user!.id }, include: { domain: { select: { hostname: true } } } });
  if (!link) throw notFound('Link not found');
  const text = qrTarget(shortUrl(link), 'preview' + randomCode(20).toLowerCase().slice(0, 13));
  const size = Math.min(opts.size, 1024);
  if (format === 'svg') return res.type('image/svg+xml').send(await renderSvg(text, { ...opts, size }));
  res.type('image/png').send(await renderPng(text, { ...opts, size }));
});

/** Logo upload as a data URL (max ~500 KB). Re-encoded with sharp, so arbitrary SVG/script content never gets stored. */
r.post('/logo', rateLimit({ name: 'qr-logo', windowSeconds: 3600, max: 30, key: (req) => req.user!.id }), body(z.object({ dataUrl: z.string().max(700_000) })), async (req, res) => {
  if (!req.user!.limits.qrLogos) throw planLimit('QR logos are available on Pro and Business plans', { feature: 'qrLogos' });
  const m = req.body.dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw badRequest('Upload a PNG, JPEG or WebP image');
  const input = Buffer.from(m[2], 'base64');
  let png: Buffer;
  try {
    png = await sharp(input, { limitInputPixels: 4096 * 4096 }).resize(512, 512, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  } catch {
    throw badRequest('That file is not a valid image');
  }
  res.status(201).json({ url: await storeImage(png, 'png') });
});

export default r;
