import { beforeEach, describe, expect, it } from 'vitest';
import { api, auth, makeUser, resetDb, BROWSER_UA } from './helpers';
import { prisma } from '../src/lib/prisma';
import { flushClickQueue } from '../src/services/click-queue.service';

beforeEach(resetDb);

describe('link creation', () => {
  it('creates random short links and validates URLs', async () => {
    const u = await makeUser();
    const res = await api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com/products/category/electronics/smartphones', title: 'Phones', tags: ['Tech', 'tech'] });
    expect(res.status).toBe(201);
    expect(res.body.link.code).toMatch(/^[A-Za-z0-9]{7}$/);
    expect(res.body.link.shortUrl).toBe(`http://localhost:4000/${res.body.link.code}`);
    expect(res.body.link.tags).toEqual(['tech']);
    expect((await api().post('/api/links').set(auth(u.token)).send({ url: 'not a url' })).status).toBe(400);
  });

  it('handles custom aliases and duplicate alias collisions', async () => {
    const a = await makeUser({ plan: 'PRO' });
    const b = await makeUser({ plan: 'PRO' });
    expect((await api().post('/api/links').set(auth(a.token)).send({ url: 'https://example.com', alias: 'my-product' })).status).toBe(201);
    const dup = await api().post('/api/links').set(auth(b.token)).send({ url: 'https://example.org', alias: 'my-product' });
    expect(dup.status).toBe(409);
    expect((await api().post('/api/links').set(auth(b.token)).send({ url: 'https://example.org', alias: 'admin' })).status).toBe(400);
    const check = await api().get('/api/links/check-alias?alias=my-product').set(auth(b.token));
    expect(check.body.available).toBe(false);
  });

  it('is race-safe for concurrent identical aliases', async () => {
    const users = await Promise.all([makeUser({ plan: 'PRO' }), makeUser({ plan: 'PRO' }), makeUser({ plan: 'PRO' })]);
    const results = await Promise.all(users.map((u) => api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com', alias: 'race-alias' })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(2);
    expect(await prisma.shortLink.count({ where: { code: 'race-alias' } })).toBe(1);
  });

  it('edits, disables and deletes links, and never exposes other users’ links', async () => {
    const u = await makeUser();
    const other = await makeUser();
    const { body } = await api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com/a' });
    const id = body.link.id;
    expect((await api().get(`/api/links/${id}`).set(auth(other.token))).status).toBe(404);
    expect((await api().patch(`/api/links/${id}`).set(auth(other.token)).send({ isActive: false })).status).toBe(404);
    const upd = await api().patch(`/api/links/${id}`).set(auth(u.token)).send({ url: 'https://example.com/b', isActive: false });
    expect(upd.body.link.destinationUrl).toBe('https://example.com/b');
    expect(upd.body.link.status).toBe('disabled');
    expect((await api().get(`/${body.link.code}`)).status).toBe(410);
    expect((await api().delete(`/api/links/${id}`).set(auth(other.token))).status).toBe(404);
    expect((await api().delete(`/api/links/${id}`).set(auth(u.token))).status).toBe(200);
    expect((await api().get(`/${body.link.code}`)).status).toBe(404);
  });

  it('lists with search, filters and pagination', async () => {
    const u = await makeUser({ plan: 'PRO' });
    for (let i = 0; i < 5; i++) await api().post('/api/links').set(auth(u.token)).send({ url: `https://example.com/${i}`, title: `Item ${i}`, tags: i % 2 ? ['odd'] : ['even'] });
    const page = await api().get('/api/links?pageSize=2&page=2').set(auth(u.token));
    expect(page.body.total).toBe(5);
    expect(page.body.items).toHaveLength(2);
    expect(page.body.totalPages).toBe(3);
    expect((await api().get('/api/links?tag=odd').set(auth(u.token))).body.total).toBe(2);
    expect((await api().get('/api/links?search=Item%203').set(auth(u.token))).body.total).toBe(1);
  });
});

describe('redirect engine', () => {
  it('redirects with configured status and records analytics asynchronously', async () => {
    const u = await makeUser({ plan: 'PRO' });
    const { body } = await api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com/landing', alias: 'perm', redirectType: 301 });
    const r = await api().get('/perm').set('User-Agent', BROWSER_UA).set('Referer', 'https://www.google.com/').set('CF-IPCountry', 'IN');
    expect(r.status).toBe(301);
    expect(r.headers.location).toBe('https://example.com/landing');
    await api().get('/perm').set('User-Agent', BROWSER_UA);
    await api().get('/perm').set('User-Agent', 'curl/8.0'); // bot
    await flushClickQueue();
    const link = await prisma.shortLink.findUniqueOrThrow({ where: { id: body.link.id } });
    expect(link.clickCount).toBe(2);
    const clicks = await prisma.linkClick.findMany({ where: { linkId: link.id }, orderBy: { occurredAt: 'asc' } });
    expect(clicks).toHaveLength(3);
    expect(clicks[0]).toMatchObject({ country: 'IN', referrerSource: 'Google', deviceType: 'DESKTOP', browser: 'Chrome', isUnique: true });
    expect(clicks[1].isUnique).toBe(false); // same visitor, same day
    expect(clicks.find((c) => c.isBot)).toBeTruthy();
    const daily = await prisma.linkAnalytics.findMany({ where: { linkId: link.id } });
    expect(daily[0]).toMatchObject({ clicks: 2, uniqueVisitors: 1 });
    // raw IPs are never stored
    expect(JSON.stringify(clicks)).not.toMatch(/127\.0\.0\.1|::ffff/);
  });

  it('handles expired, scheduled and unknown links', async () => {
    const u = await makeUser();
    const exp = await api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com', expiresAt: new Date(Date.now() + 1500).toISOString() });
    expect(exp.status).toBe(201);
    const sched = await api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com', activatesAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect((await api().get(`/${sched.body.link.code}`)).status).toBe(404);
    expect((await api().get(`/${exp.body.link.code}`).set('User-Agent', BROWSER_UA)).status).toBe(302);
    await new Promise((r) => setTimeout(r, 1600));
    // cache entry stores expiresAt, so expiry is enforced even when cached
    const expired = await api().get(`/${exp.body.link.code}`);
    expect(expired.status).toBe(410);
    expect(expired.text).toMatch(/expired/i);
    expect((await api().get('/doesnotexist')).status).toBe(404);
    expect((await api().get('/%3Cscript%3E')).status).toBe(404);
    expect((await api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com', expiresAt: '2001-01-01T00:00:00Z' })).status).toBe(400);
  });

  it('protects password links and rate-limits guessing', async () => {
    const u = await makeUser({ plan: 'PRO' });
    await api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com/secret', alias: 'secret-doc', password: 'open-sesame' });
    const gate = await api().get('/secret-doc');
    expect(gate.status).toBe(401);
    expect(gate.text).toMatch(/password protected/i);
    expect(gate.text).not.toMatch(/example\.com\/secret/);
    const wrong = await api().post('/secret-doc/unlock').type('form').send({ password: 'nope' });
    expect(wrong.status).toBe(401);
    const ok = await api().post('/secret-doc/unlock').type('form').send({ password: 'open-sesame' });
    expect(ok.status).toBe(302);
    expect(ok.headers.location).toBe('https://example.com/secret');
    const cookie = (ok.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    expect((await api().get('/secret-doc').set('Cookie', cookie)).status).toBe(302);
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await api().post('/secret-doc/unlock').type('form').send({ password: 'guess' + i })).status;
    expect(last).toBe(429);
  });

  it('invalidates the redirect cache when the destination changes', async () => {
    const u = await makeUser({ plan: 'PRO' });
    const { body } = await api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com/v1', alias: 'cached' });
    expect((await api().get('/cached')).headers.location).toBe('https://example.com/v1');
    await api().patch(`/api/links/${body.link.id}`).set(auth(u.token)).send({ url: 'https://example.com/v2' });
    expect((await api().get('/cached')).headers.location).toBe('https://example.com/v2');
  });

  it('resolves verified custom domains via the Host header only', async () => {
    const u = await makeUser({ plan: 'BUSINESS' });
    const d = await api().post('/api/domains').set(auth(u.token)).send({ hostname: 'go.brand.localhost' });
    expect(d.status).toBe(201);
    expect((await api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com', alias: 'shop', domainId: d.body.domain.id })).status).toBe(400); // not verified yet
    expect((await api().post(`/api/domains/${d.body.domain.id}/verify`).set(auth(u.token))).body.verified).toBe(true);
    const l = await api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com/shop', alias: 'shop', domainId: d.body.domain.id });
    expect(l.body.link.shortUrl).toBe('https://go.brand.localhost/shop');
    expect((await api().get('/shop').set('Host', 'go.brand.localhost:4000')).headers.location).toBe('https://example.com/shop');
    expect((await api().get('/shop')).status).toBe(404); // not on the default domain
    expect((await api().get('/shop').set('Host', 'evil.example')).status).toBe(404);
    // same alias is free on the default domain
    expect((await api().post('/api/links').set(auth(u.token)).send({ url: 'https://example.com/other', alias: 'shop' })).status).toBe(201);
  });

  it('shows a warning interstitial for flagged destinations', async () => {
    const u = await makeUser();
    const r = await api().post('/api/links').set(auth(u.token)).send({ url: 'http://secure-login-verify.example.xyz/wallet' });
    expect(r.status).toBe(201);
    expect(r.body.link.moderationStatus).toBe('FLAGGED');
    const page = await api().get(`/${r.body.link.code}`);
    expect(page.status).toBe(200);
    expect(page.text).toMatch(/Check before you continue/);
    expect((await api().get(`/${r.body.link.code}?confirm=1`)).status).toBe(302);
  });
});
