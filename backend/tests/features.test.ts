import { beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { api, auth, makeUser, resetDb, BROWSER_UA } from './helpers';
import { prisma } from '../src/lib/prisma';
import { flushClickQueue } from '../src/services/click-queue.service';

beforeEach(resetDb);

const newLink = async (token: string, body: Record<string, unknown> = {}) =>
  (await api().post('/api/links').set(auth(token)).send({ url: 'https://example.com/page', ...body })).body.link;

const binary = (res: import('superagent').Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('QR codes', () => {
  it('generates, saves and downloads PNG and SVG; tracks scans separately', async () => {
    const u = await makeUser({ plan: 'PRO' });
    const link = await newLink(u.token, { alias: 'qr-target' });
    const created = await api().post('/api/qr').set(auth(u.token)).send({ linkId: link.id, name: 'Poster', fgColor: '#1e1b4b', bgColor: '#ffffff', size: 300 });
    expect(created.status).toBe(201);
    const qr = created.body.qr;
    expect(qr.encodedUrl).toBe(`http://localhost:4000/qr-target?qr=${qr.id}`);

    const png = await api().get(`/api/qr/${qr.id}/download?format=png`).set(auth(u.token)).buffer(true).parse(binary);
    expect(png.headers['content-type']).toBe('image/png');
    const meta = await sharp(png.body as Buffer).metadata();
    expect(meta.width).toBe(300);
    const svg = await api().get(`/api/qr/${qr.id}/download?format=svg`).set(auth(u.token)).buffer(true).parse(binary);
    expect((svg.body as Buffer).toString()).toMatch(/^<svg/);
    expect((svg.body as Buffer).toString()).toContain('#1e1b4b');

    // low-contrast designs are refused
    expect((await api().post('/api/qr').set(auth(u.token)).send({ linkId: link.id, name: 'x', fgColor: '#777777', bgColor: '#888888' })).status).toBe(400);

    // scans via QR are attributed to the QR code; plain clicks are not
    await api().get(`/qr-target?qr=${qr.id}`).set('User-Agent', BROWSER_UA);
    await api().get('/qr-target').set('User-Agent', BROWSER_UA);
    await api().get('/qr-target?qr=forgedqrid00000000000').set('User-Agent', BROWSER_UA); // forged id
    await flushClickQueue();
    expect((await prisma.qRCode.findUniqueOrThrow({ where: { id: qr.id } })).scanCount).toBe(1);
    const l = await prisma.shortLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(l).toMatchObject({ clickCount: 3, qrScanCount: 1 });
  });

  it('accepts logo uploads on paid plans only and embeds them', async () => {
    const free = await makeUser();
    const pro = await makeUser({ plan: 'PRO' });
    const logo = await sharp({ create: { width: 64, height: 64, channels: 4, background: '#ef4444' } }).png().toBuffer();
    const dataUrl = `data:image/png;base64,${logo.toString('base64')}`;
    expect((await api().post('/api/qr/logo').set(auth(free.token)).send({ dataUrl })).status).toBe(402);
    const up = await api().post('/api/qr/logo').set(auth(pro.token)).send({ dataUrl });
    expect(up.status).toBe(201);
    expect((await api().post('/api/qr/logo').set(auth(pro.token)).send({ dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' })).status).toBe(400);
    const link = await newLink(pro.token);
    const prev = await api().post('/api/qr/preview').set(auth(pro.token)).send({ linkId: link.id, logoUrl: up.body.url, size: 256 }).buffer(true).parse(binary);
    expect(prev.status).toBe(200);
    expect(prev.headers['content-type']).toBe('image/png');
  });
});

describe('analytics API', () => {
  it('returns summary, series and breakdowns scoped to the owner', async () => {
    const u = await makeUser({ plan: 'PRO' });
    const other = await makeUser({ plan: 'PRO' });
    const link = await newLink(u.token, { alias: 'stats' });
    await api().get('/stats').set('User-Agent', BROWSER_UA).set('CF-IPCountry', 'US').set('Referer', 'https://facebook.com/');
    await api().get('/stats').set('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile/15E148 Safari/604.1').set('CF-IPCountry', 'IN');
    await flushClickQueue();
    const s = await api().get('/api/analytics/summary').set(auth(u.token));
    expect(s.body).toMatchObject({ totalLinks: 1, totalClicks: 2, clicks: 2, uniqueVisitors: 2 });
    const series = await api().get('/api/analytics/timeseries?interval=day').set(auth(u.token));
    expect(series.body.points).toHaveLength(30);
    expect(series.body.points.at(-1).clicks).toBe(2);
    const countries = await api().get(`/api/analytics/breakdown/country?linkId=${link.id}`).set(auth(u.token));
    expect(countries.body.items.map((i: { label: string }) => i.label).sort()).toEqual(['IN', 'US']);
    const devices = await api().get('/api/analytics/breakdown/device').set(auth(u.token));
    expect(devices.body.items.map((i: { label: string }) => i.label).sort()).toEqual(['DESKTOP', 'MOBILE']);
    expect((await api().get(`/api/analytics/summary?linkId=${link.id}`).set(auth(other.token))).status).toBe(404);
    expect((await api().get('/api/analytics/summary').set(auth(other.token))).body.totalClicks).toBe(0);
    const csv = await api().get('/api/analytics/export.csv').set(auth(u.token));
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('stats');
    expect((await api().get('/api/analytics/breakdown/password').set(auth(u.token))).status).toBe(400);
  });

  it('limits free plans to basic analytics', async () => {
    const u = await makeUser();
    expect((await api().get('/api/analytics/summary').set(auth(u.token))).status).toBe(200);
    expect((await api().get('/api/analytics/breakdown/country').set(auth(u.token))).status).toBe(402);
    expect((await api().get('/api/analytics/export.csv').set(auth(u.token))).status).toBe(402);
    const d = await api().get('/api/analytics/dashboard').set(auth(u.token));
    expect(d.body.advanced).toBeNull();
  });
});

describe('campaigns', () => {
  it('creates campaigns, attaches links, applies UTM, compares and tracks conversions', async () => {
    const u = await makeUser({ plan: 'PRO' });
    const l1 = await newLink(u.token, { alias: 'camp-a' });
    const l2 = await newLink(u.token, { alias: 'camp-b', campaignName: 'Second' });
    const c = await api().post('/api/campaigns').set(auth(u.token)).send({ name: 'Launch', utmSource: 'newsletter', utmMedium: 'email', conversionTracking: true, linkIds: [l1.id] });
    expect(c.status).toBe(201);
    const r = await api().get('/camp-a').set('User-Agent', BROWSER_UA);
    const dest = new URL(r.headers.location);
    expect(dest.searchParams.get('utm_source')).toBe('newsletter');
    const cid = dest.searchParams.get('lnk_cid')!;
    expect(cid).toBeTruthy();
    await api().get('/camp-b').set('User-Agent', BROWSER_UA);
    await flushClickQueue();
    expect((await api().post('/api/public/conversions').send({ clickId: cid, event: 'purchase', value: 999 })).status).toBe(201);
    expect((await api().post('/api/public/conversions').send({ clickId: cid, event: 'purchase' })).body.duplicate).toBe(true);
    expect((await api().post('/api/public/conversions').send({ clickId: 'cnotarealclick' })).status).toBe(400);

    const list = await api().get('/api/campaigns').set(auth(u.token));
    expect(list.body.items).toHaveLength(2); // "Second" created from campaignName
    const second = list.body.items.find((x: { name: string }) => x.name === 'Second');
    const cmp = await api().get(`/api/campaigns/compare?ids=${c.body.campaign.id},${second.id}`).set(auth(u.token));
    const launch = cmp.body.items.find((x: { name: string }) => x.name === 'Launch');
    expect(launch).toMatchObject({ conversions: 1, conversionRate: 100 });
    expect(launch.summary.clicks).toBe(1);
    const detail = await api().get(`/api/campaigns/${c.body.campaign.id}`).set(auth(u.token));
    expect(detail.body.links).toHaveLength(1);
    expect(detail.body.conversions[0]).toMatchObject({ name: 'purchase', count: 1, value: 999 });
    expect((await api().get(`/api/campaigns/${c.body.campaign.id}/export.csv`).set(auth(u.token))).text).toContain('Launch');
  });

  it('is not available on the free plan', async () => {
    const u = await makeUser();
    expect((await api().post('/api/campaigns').set(auth(u.token)).send({ name: 'x' })).status).toBe(402);
  });
});

describe('plan restrictions (enforced server-side)', () => {
  it('enforces monthly link limits atomically', async () => {
    const u = await makeUser();
    // pre-fill 23 of the 25 free links
    await prisma.shortLink.createMany({ data: Array.from({ length: 23 }, (_, i) => ({ userId: u.user.id, code: `pre${i}abc`, destinationUrl: 'https://example.com' })) });
    const results = await Promise.all(Array.from({ length: 5 }, () => api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com' })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    expect(results.filter((r) => r.status === 402)).toHaveLength(3);
    expect(await prisma.shortLink.count({ where: { userId: u.user.id } })).toBe(25);
  });

  it('ignores any plan the client claims', async () => {
    const u = await makeUser();
    const r = await api().post('/api/links').set(auth(u.token)).set('X-Plan', 'BUSINESS').send({ url: 'https://example.com', alias: 'free-alias', plan: 'BUSINESS' });
    expect(r.status).toBe(402);
    expect((await api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com', password: 'secret' })).status).toBe(402);
    expect((await api().post('/api/links/bulk').set(auth(u.token)).send({ links: [{ url: 'https://example.com' }] })).status).toBe(402);
    expect((await api().post('/api/domains').set(auth(u.token)).send({ hostname: 'go.example.com' })).status).toBe(402);
    expect((await api().post('/api/api-keys').set(auth(u.token)).send({ name: 'k', scopes: ['links:read'] })).status).toBe(402);
  });

  it('falls back to free when a paid period has ended', async () => {
    const u = await makeUser({ plan: 'PRO' });
    await prisma.subscription.update({ where: { userId: u.user.id }, data: { currentPeriodEnd: new Date(Date.now() - 1000) } });
    expect((await api().get('/api/auth/me').set(auth(u.token))).body.plan).toBe('FREE');
  });

  it('bulk-creates with per-row results on Business', async () => {
    const u = await makeUser({ plan: 'BUSINESS' });
    const r = await api().post('/api/links/bulk').set(auth(u.token)).send({ links: [{ url: 'https://a.example.com' }, { url: 'javascript:alert(1)' }, { url: 'https://b.example.com', alias: 'bulk-b' }] });
    expect(r.status).toBe(207);
    expect(r.body).toMatchObject({ created: 2, failed: 1 });
    expect(r.body.results[1].error).toMatch(/http/);
  });
});

describe('API keys', () => {
  it('shows the secret once, stores only a hash, and enforces scopes and revocation', async () => {
    const u = await makeUser({ plan: 'BUSINESS' });
    const k = await api().post('/api/api-keys').set(auth(u.token)).send({ name: 'CI', scopes: ['links:read'] });
    expect(k.status).toBe(201);
    const secret = k.body.secret as string;
    expect(secret).toMatch(/^lnk_live_/);
    const stored = await prisma.aPIKey.findUniqueOrThrow({ where: { id: k.body.key.id } });
    expect(stored.keyHash).not.toContain(secret);
    expect(JSON.stringify((await api().get('/api/api-keys').set(auth(u.token))).body)).not.toContain(secret);

    expect((await api().get('/api/v1/links').set('X-API-Key', secret)).status).toBe(200);
    expect((await api().post('/api/v1/links').set('Authorization', `Bearer ${secret}`).send({ url: 'https://example.com' })).status).toBe(403);
    expect((await api().get('/api/v1/links').set('X-API-Key', 'lnk_live_wrong')).status).toBe(401);
    expect((await api().get('/api/links').set('X-API-Key', secret)).status).toBe(401); // dashboard API needs a user session

    const w = await api().post('/api/api-keys').set(auth(u.token)).send({ name: 'Writer', scopes: ['links:write', 'analytics:read'] });
    const created = await api().post('/api/v1/links').set('X-API-Key', w.body.secret).send({ url: 'https://example.com/api' });
    expect(created.status).toBe(201);
    expect((await api().get(`/api/v1/links/${created.body.data.id}/analytics`).set('X-API-Key', w.body.secret)).status).toBe(200);

    await api().delete(`/api/api-keys/${k.body.key.id}`).set(auth(u.token));
    expect((await api().get('/api/v1/links').set('X-API-Key', secret)).status).toBe(401);
    await new Promise((r) => setTimeout(r, 300));
    const usage = await api().get('/api/api-keys/usage').set(auth(u.token));
    expect(usage.body.recent.length).toBeGreaterThan(0);
  });

  it('stops working when the owner downgrades', async () => {
    const u = await makeUser({ plan: 'BUSINESS' });
    const k = await api().post('/api/api-keys').set(auth(u.token)).send({ name: 'CI', scopes: ['links:read'] });
    await prisma.subscription.update({ where: { userId: u.user.id }, data: { plan: 'FREE' } });
    expect((await api().get('/api/v1/links').set('X-API-Key', k.body.secret)).status).toBe(402);
  });
});

describe('admin', () => {
  it('requires the admin role', async () => {
    const u = await makeUser({ plan: 'BUSINESS' });
    for (const path of ['/api/admin/stats', '/api/admin/users', '/api/admin/links', '/api/admin/reports', '/api/admin/health']) {
      expect((await api().get(path).set(auth(u.token))).status).toBe(403);
    }
    expect((await api().get('/api/admin/stats')).status).toBe(401);
  });

  it('moderates reported links and suspends users', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const u = await makeUser();
    const link = await newLink(u.token);
    for (let i = 0; i < 3; i++) await api().post('/api/public/report').send({ url: link.shortUrl, reason: 'phishing' });
    expect((await prisma.shortLink.findUniqueOrThrow({ where: { id: link.id } })).moderationStatus).toBe('FLAGGED'); // auto-flag at 3 reports
    const reports = await api().get('/api/admin/reports?status=OPEN').set(auth(admin.token));
    expect(reports.body.total).toBe(3);
    expect(JSON.stringify(reports.body)).not.toContain('reporterIpHash');
    await api().patch(`/api/admin/reports/${reports.body.items[0].id}`).set(auth(admin.token)).send({ status: 'RESOLVED', blockLink: true });
    expect((await api().get(`/${link.code}`)).status).toBe(451);
    await api().post(`/api/admin/links/${link.id}/moderate`).set(auth(admin.token)).send({ action: 'unblock' });
    expect((await api().get(`/${link.code}`)).status).toBe(302);

    await api().patch(`/api/admin/users/${u.user.id}`).set(auth(admin.token)).send({ status: 'SUSPENDED' });
    expect((await api().get('/api/auth/me').set(auth(u.token))).status).toBe(401);
    expect((await api().get(`/${link.code}`)).status).toBe(404); // suspended owners' links stop working
    expect((await api().patch(`/api/admin/users/${admin.user.id}`).set(auth(admin.token)).send({ role: 'USER' })).status).toBe(400);
    const stats = await api().get('/api/admin/stats').set(auth(admin.token));
    expect(stats.body.totalUsers).toBe(2);
    const health = await api().get('/api/admin/health').set(auth(admin.token));
    expect(health.body.database.ok).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: { startsWith: 'admin.' } } })).toBeGreaterThanOrEqual(3);
  });
});

describe('security edge cases', () => {
  it('blocks SSRF targets, unsafe protocols and self-referencing links', async () => {
    const u = await makeUser();
    for (const url of ['http://169.254.169.254/latest/meta-data/', 'http://127.0.0.1:6379', 'javascript:alert(document.cookie)', 'data:text/html;base64,PHNjcmlwdD4=', 'http://localhost:4000/abc', 'file:///etc/passwd', 'http://0x7f000001/']) {
      const r = await api().post('/api/links').set(auth(u.token)).send({ url });
      expect(r.status, url).toBe(400);
    }
  });
  it('never redirects to a URL taken from the request (no open redirect)', async () => {
    const u = await makeUser();
    const link = await newLink(u.token);
    const r = await api().get(`/${link.code}?url=https://evil.example&next=https://evil.example&redirect=//evil.example`).set('User-Agent', BROWSER_UA);
    expect(r.headers.location).toBe('https://example.com/page');
  });
  it('escapes user content in HTML pages', async () => {
    const u = await makeUser();
    const link = await newLink(u.token, { url: 'http://secure-login-verify.example.xyz/"><script>alert(1)</script>' });
    const page = await api().get(`/${link.code}`);
    expect(page.text).not.toContain('<script>alert(1)</script>');
  });
  it('rate limits auth endpoints', async () => {
    let status = 0;
    for (let i = 0; i < 25; i++) status = (await api().post('/api/auth/login').send({ email: `x${i}@x.dev`, password: 'whatever1' })).status;
    expect(status).toBe(429);
  });
  it('rejects malformed JSON cleanly', async () => {
    const r = await api().post('/api/auth/login').set('Content-Type', 'application/json').send('{bad');
    expect(r.status).toBe(400);
  });
});
