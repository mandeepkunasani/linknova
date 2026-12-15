import QRCode from 'qrcode';
import sharp from 'sharp';
import { z } from 'zod';
import { loadStoredImage } from '../lib/storage';
import { escapeHtml } from '../lib/mailer';

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colors must be hex values like #1a2b3c');

export const qrOptionsSchema = z.object({
  fgColor: hex.default('#000000'),
  bgColor: hex.default('#ffffff'),
  size: z.coerce.number().int().min(128).max(2048).default(512),
  margin: z.coerce.number().int().min(0).max(10).default(2),
  errorCorrection: z.enum(['L', 'M', 'Q', 'H']).default('M'),
  logoUrl: z.string().url().max(500).nullable().optional(),
});
export type QrOptions = z.infer<typeof qrOptionsSchema>;

function luminance(h: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a: string, b: string) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

const ecFor = (o: QrOptions) => (o.logoUrl ? 'H' : o.errorCorrection);

async function logoPng(o: QrOptions, px: number) {
  if (!o.logoUrl) return null;
  const raw = await loadStoredImage(o.logoUrl);
  if (!raw) return null;
  const inner = Math.round(px * 0.8);
  const logo = await sharp(raw).resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const pad = Math.round((px - inner) / 2);
  return sharp({ create: { width: px, height: px, channels: 4, background: o.bgColor } })
    .composite([{ input: Buffer.from(`<svg width="${px}" height="${px}"><rect width="${px}" height="${px}" rx="${Math.round(px * 0.18)}" fill="${o.bgColor}"/></svg>`), blend: 'dest-in' }, { input: logo, left: pad, top: pad }])
    .png()
    .toBuffer();
}

export async function renderPng(text: string, o: QrOptions): Promise<Buffer> {
  const qr = await QRCode.toBuffer(text, { type: 'png', width: o.size, margin: o.margin, errorCorrectionLevel: ecFor(o), color: { dark: o.fgColor, light: o.bgColor } });
  const logoSize = Math.round(o.size * 0.22);
  const logo = await logoPng(o, logoSize);
  if (!logo) return qr;
  const meta = await sharp(qr).metadata();
  const w = meta.width ?? o.size;
  return sharp(qr).composite([{ input: logo, left: Math.round((w - logoSize) / 2), top: Math.round((w - logoSize) / 2) }]).png().toBuffer();
}

export async function renderSvg(text: string, o: QrOptions): Promise<string> {
  let svg = await QRCode.toString(text, { type: 'svg', width: o.size, margin: o.margin, errorCorrectionLevel: ecFor(o), color: { dark: o.fgColor, light: o.bgColor } });
  const logoSize = Math.round(o.size * 0.22);
  const logo = await logoPng(o, logoSize);
  if (logo) {
    const vb = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
    const units = vb ? Number(vb[1]) : o.size;
    const s = (units * 0.22).toFixed(2);
    const off = ((units - units * 0.22) / 2).toFixed(2);
    svg = svg.replace('</svg>', `<image x="${off}" y="${off}" width="${s}" height="${s}" href="data:image/png;base64,${logo.toString('base64')}"/></svg>`);
  }
  return svg.replace('<svg ', `<svg data-generator="${escapeHtml('LinkNova')}" `);
}

export const qrTarget = (shortUrl: string, qrId: string) => `${shortUrl}?qr=${qrId}`;
