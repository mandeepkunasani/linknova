/**
 * Seeds demo data: an admin, one user per plan, and ~60 days of realistic click history
 * for the Business demo account. Safe to re-run: demo accounts are recreated.
 *
 *   npm run db:seed
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type DeviceType, type Plan } from '../src/generated/prisma/client';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

const DEMO = [
  { email: 'admin@linknova.dev', name: 'Ava Admin', role: 'ADMIN' as const, plan: 'BUSINESS' as Plan, password: 'Admin@12345' },
  { email: 'business@linknova.dev', name: 'Bianca Business', role: 'USER' as const, plan: 'BUSINESS' as Plan, password: 'Demo@12345' },
  { email: 'pro@linknova.dev', name: 'Priya Pro', role: 'USER' as const, plan: 'PRO' as Plan, password: 'Demo@12345' },
  { email: 'free@linknova.dev', name: 'Farhan Free', role: 'USER' as const, plan: 'FREE' as Plan, password: 'Demo@12345' },
];

let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
function pick<T>(items: [T, number][]): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of items) if ((r -= w) <= 0) return v;
  return items[0][0];
}
const code = () => crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, 'x').slice(0, 7);

const GEO: [[string, string, string], number][] = [
  [['IN', 'Tamil Nadu', 'Chennai'], 18], [['IN', 'Karnataka', 'Bengaluru'], 14], [['IN', 'Maharashtra', 'Mumbai'], 12], [['IN', 'Delhi', 'New Delhi'], 10],
  [['US', 'California', 'San Francisco'], 9], [['US', 'New York', 'New York'], 7], [['GB', 'England', 'London'], 6], [['DE', 'Berlin', 'Berlin'], 4],
  [['AE', 'Dubai', 'Dubai'], 4], [['SG', 'Singapore', 'Singapore'], 4], [['CA', 'Ontario', 'Toronto'], 3], [['AU', 'New South Wales', 'Sydney'], 3],
];
const DEVICES: [[DeviceType, string, string], number][] = [
  [['MOBILE', 'Chrome', 'Android'], 34], [['MOBILE', 'Mobile Safari', 'iOS'], 22], [['DESKTOP', 'Chrome', 'Windows'], 20], [['DESKTOP', 'Safari', 'Mac OS'], 8],
  [['DESKTOP', 'Edge', 'Windows'], 6], [['DESKTOP', 'Firefox', 'Linux'], 4], [['TABLET', 'Mobile Safari', 'iOS'], 4], [['TABLET', 'Chrome', 'Android'], 2],
];
const REFS: [[string, string | null], number][] = [
  [['Direct', null], 30], [['Google', 'google.com'], 20], [['Instagram', 'instagram.com'], 16], [['Facebook', 'facebook.com'], 10],
  [['LinkedIn', 'linkedin.com'], 8], [['X / Twitter', 't.co'], 6], [['WhatsApp', 'wa.me'], 6], [['Other', 'news.ycombinator.com'], 4],
];

async function main() {
  await prisma.user.deleteMany({ where: { email: { in: DEMO.map((d) => d.email) } } });
  await prisma.customDomain.deleteMany({ where: { hostname: 'go.demo.localhost' } });

  const users: Record<string, string> = {};
  for (const d of DEMO) {
    const u = await prisma.user.create({
      data: {
        email: d.email, name: d.name, role: d.role, passwordHash: await bcrypt.hash(d.password, 12), emailVerified: true, emailVerifiedAt: new Date(),
        lastLoginAt: new Date(), subscription: { create: { plan: d.plan, currentPeriodEnd: d.plan === 'FREE' ? null : new Date(Date.now() + 365 * 86_400_000) } },
      },
    });
    users[d.email] = u.id;
  }

  const uid = users['business@linknova.dev'];
  const [marketing, social, docs] = await Promise.all(
    [['Marketing', '#6366f1'], ['Social', '#ec4899'], ['Docs', '#14b8a6']].map(([name, color]) => prisma.folder.create({ data: { userId: uid, name, color } })),
  );
  const domain = await prisma.customDomain.create({ data: { userId: uid, hostname: 'go.demo.localhost', verificationToken: 'demo-token', status: 'VERIFIED', verifiedAt: new Date() } });
  const diwali = await prisma.campaign.create({ data: { userId: uid, name: 'Diwali Sale 2026', description: 'Festive discount push across social and email.', utmSource: 'linknova', utmMedium: 'social', utmCampaign: 'diwali-2026', conversionTracking: true } });
  const launch = await prisma.campaign.create({ data: { userId: uid, name: 'Product Launch', description: 'New smartphone line launch.', utmSource: 'linknova', utmMedium: 'email', utmCampaign: 'launch' } });

  const linkDefs = [
    { title: 'Smartphones category', url: 'https://example.com/products/category/electronics/smartphones', alias: 'my-product', folder: marketing.id, camp: launch, tags: ['electronics', 'launch'], weight: 9 },
    { title: 'Diwali landing page', url: 'https://example.com/sale/diwali', alias: 'diwali', folder: marketing.id, camp: diwali, tags: ['sale'], weight: 10 },
    { title: 'Instagram bio link', url: 'https://example.com/links/instagram', alias: 'insta', folder: social.id, camp: diwali, tags: ['social'], weight: 7 },
    { title: 'Spring newsletter', url: 'https://example.com/newsletter/spring', folder: marketing.id, camp: launch, tags: ['email'], weight: 4 },
    { title: 'API documentation', url: 'https://docs.example.com/api/v2/getting-started', folder: docs.id, tags: ['docs'], weight: 3 },
    { title: 'Careers page', url: 'https://example.com/careers', tags: ['hiring'], weight: 2 },
    { title: 'Webinar registration', url: 'https://example.com/events/webinar-ai', alias: 'webinar', folder: marketing.id, tags: ['events'], weight: 5, expires: -3 },
    { title: 'Founder story (YouTube)', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', folder: social.id, tags: ['video'], weight: 6 },
    { title: 'Private investor deck', url: 'https://example.com/investors/deck-2026', alias: 'deck', password: 'investor', tags: ['private'], weight: 1 },
    { title: 'Holiday preview (scheduled)', url: 'https://example.com/holiday-preview', activates: 10, tags: ['sale'], weight: 0 },
    { title: 'Branded store link', url: 'https://shop.example.com/', alias: 'store', domain: domain.id, folder: marketing.id, tags: ['shop'], weight: 5 },
    { title: 'Changelog', url: 'https://example.com/changelog', folder: docs.id, tags: ['docs'], weight: 2 },
  ];

  const links = [];
  for (const [i, d] of linkDefs.entries()) {
    const created = new Date(Date.now() - (60 - i * 2) * 86_400_000);
    const l = await prisma.shortLink.create({
      data: {
        userId: uid, code: d.alias ?? code(), isCustomAlias: Boolean(d.alias), domainKey: d.domain ?? '', domainId: d.domain ?? null,
        destinationUrl: d.url, title: d.title, tags: d.tags, folderId: d.folder ?? null, campaignName: d.camp?.name ?? null,
        passwordHash: d.password ? await bcrypt.hash(d.password, 10) : null,
        expiresAt: d.expires ? new Date(Date.now() + d.expires * 86_400_000) : null,
        activatesAt: d.activates ? new Date(Date.now() + d.activates * 86_400_000) : null,
        createdAt: created,
      },
    });
    if (d.camp) await prisma.campaignLink.create({ data: { campaignId: d.camp.id, linkId: l.id } });
    links.push({ link: l, weight: d.weight, created, expires: l.expiresAt });
  }
  const qr = await prisma.qRCode.create({ data: { userId: uid, linkId: links[1].link.id, name: 'Diwali poster QR', fgColor: '#312e81', bgColor: '#ffffff', size: 768, errorCorrection: 'Q' } });
  await prisma.qRCode.create({ data: { userId: uid, linkId: links[0].link.id, name: 'Packaging QR', fgColor: '#0f172a', bgColor: '#f8fafc' } });

  // ── synthetic click history ──
  const DAY = 86_400_000;
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  const clicks: Parameters<typeof prisma.linkClick.createMany>[0]['data'] = [];
  const agg = new Map<string, { linkId: string; date: Date; clicks: number; uniq: number; qr: number }>();
  const totals = new Map<string, { clicks: number; qr: number; last: Date }>();
  for (const { link, weight, created, expires } of links) {
    if (!weight) continue;
    for (let d = 59; d >= 0; d--) {
      const day = new Date(today.getTime() - d * DAY);
      if (day < new Date(created.toISOString().slice(0, 10))) continue;
      if (expires && day > expires) continue;
      const trend = 1 + (59 - d) / 60; // growing traffic
      const weekend = [0, 6].includes(day.getUTCDay()) ? 0.7 : 1;
      const n = Math.round(weight * trend * weekend * (0.5 + rand() * 1.4));
      const seen = new Set<string>();
      for (let k = 0; k < n; k++) {
        const hour = pick([[9, 6], [10, 7], [11, 7], [12, 8], [13, 7], [14, 6], [15, 6], [16, 6], [17, 7], [18, 8], [19, 9], [20, 9], [21, 8], [22, 5], [23, 3], [0, 2], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 2], [7, 3], [8, 4]] as [number, number][]);
        const at = new Date(day.getTime() + hour * 3_600_000 + Math.floor(rand() * 3_600_000));
        if (at > new Date()) continue;
        const [country, region, city] = pick(GEO);
        const [deviceType, browser, os] = pick(DEVICES);
        const isQr = link.id === links[1].link.id && rand() < 0.3;
        const [refSource, ref] = isQr ? ['QR code', null] : pick(REFS);
        const visitor = `v${Math.floor(rand() * n * 0.8)}`;
        const unique = !seen.has(visitor);
        seen.add(visitor);
        clicks.push({ linkId: link.id, qrCodeId: isQr ? qr.id : null, source: isQr ? 'QR' : 'LINK', occurredAt: at, visitorHash: crypto.createHash('sha256').update(link.id + day.toISOString() + visitor).digest('hex').slice(0, 40), isUnique: unique, country, region, city, deviceType, browser, os, referrer: ref, referrerSource: refSource });
        const key = `${link.id}|${day.toISOString()}`;
        const a = agg.get(key) ?? { linkId: link.id, date: day, clicks: 0, uniq: 0, qr: 0 };
        a.clicks++;
        if (unique) a.uniq++;
        if (isQr) a.qr++;
        agg.set(key, a);
        const t = totals.get(link.id) ?? { clicks: 0, qr: 0, last: new Date(0) };
        t.clicks++;
        if (isQr) t.qr++;
        if (at > t.last) t.last = at;
        totals.set(link.id, t);
      }
    }
  }
  for (let i = 0; i < clicks.length; i += 2000) await prisma.linkClick.createMany({ data: (clicks as object[]).slice(i, i + 2000) as typeof clicks });
  await prisma.linkAnalytics.createMany({ data: [...agg.values()].map((a) => ({ linkId: a.linkId, date: a.date, clicks: a.clicks, uniqueVisitors: a.uniq, qrScans: a.qr })) });
  for (const [id, t] of totals) await prisma.shortLink.update({ where: { id }, data: { clickCount: t.clicks, qrScanCount: t.qr, lastClickedAt: t.last } });
  await prisma.qRCode.update({ where: { id: qr.id }, data: { scanCount: totals.get(links[1].link.id)?.qr ?? 0 } });

  // conversions for the Diwali campaign
  const diwaliClicks = await prisma.linkClick.findMany({ where: { linkId: links[1].link.id }, select: { id: true, occurredAt: true }, take: 400 });
  await prisma.conversionEvent.createMany({ data: diwaliClicks.filter(() => rand() < 0.08).map((c) => ({ campaignId: diwali.id, linkId: links[1].link.id, clickId: c.id, name: 'purchase', value: Math.round(500 + rand() * 4500), occurredAt: c.occurredAt })) });

  // Pro + Free users get a few links too
  for (const [email, n] of [['pro@linknova.dev', 4], ['free@linknova.dev', 2]] as const) {
    for (let i = 0; i < n; i++) await prisma.shortLink.create({ data: { userId: users[email], code: code(), destinationUrl: `https://example.org/${email.split('@')[0]}/page-${i + 1}`, title: `Sample link ${i + 1}` } });
  }

  // A flagged link + abuse reports for the admin moderation queue
  const sketchy = await prisma.shortLink.create({
    data: { userId: users['free@linknova.dev'], code: code(), destinationUrl: 'http://secure-login-verify-account.example.xyz/wallet/unlock', title: 'Account check', riskLevel: 'MEDIUM', riskReasons: ['Top-level domain ".xyz" is frequently abused', 'Contains credential-related keywords: login, verify, wallet, unlock', 'Destination is not using HTTPS'], moderationStatus: 'FLAGGED' },
  });
  await prisma.abuseReport.createMany({
    data: [
      { linkId: sketchy.id, reportedUrl: `http://localhost:4000/${sketchy.code}`, reason: 'phishing', details: 'Asked me for my bank password.', reporterEmail: 'reporter@example.com' },
      { linkId: sketchy.id, reportedUrl: `http://localhost:4000/${sketchy.code}`, reason: 'scam' },
    ],
  });

  // API key for the business user (printed once)
  const secret = `lnk_live_${crypto.randomBytes(24).toString('base64url')}`;
  await prisma.aPIKey.create({ data: { userId: uid, name: 'Demo integration', prefix: secret.slice(0, 14), keyHash: crypto.createHash('sha256').update(secret).digest('hex'), scopes: ['links:read', 'links:write', 'analytics:read'] } });

  await prisma.notification.createMany({
    data: [
      { userId: uid, type: 'welcome', title: 'Welcome to LinkNova', body: 'Your Business workspace is ready. Try creating a branded link on go.demo.localhost.' },
      { userId: uid, type: 'domain.verified', title: 'Domain verified', body: 'go.demo.localhost is verified (development domain).' },
    ],
  });

  console.log(`Seeded ${clicks.length} clicks across ${links.length} links.`);
  console.log('Demo accounts:');
  for (const d of DEMO) console.log(`  ${d.email.padEnd(24)} ${d.password.padEnd(12)} ${d.plan}${d.role === 'ADMIN' ? ' (admin)' : ''}`);
  console.log(`Business demo API key (shown once): ${secret}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
