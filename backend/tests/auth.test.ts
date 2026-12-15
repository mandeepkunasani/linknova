import { beforeEach, describe, expect, it } from 'vitest';
import { api, auth, makeUser, resetDb } from './helpers';
import { devOutbox } from '../src/lib/mailer';
import { prisma } from '../src/lib/prisma';

const cookieOf = (res: { headers: Record<string, unknown> }) => ((res.headers['set-cookie'] as string[]) ?? []).find((c) => c.startsWith('ln_rt='))!.split(';')[0];
const tokenFromOutbox = (kind: string) => new URL(devOutbox.find((e) => e.text.includes(kind))!.text.match(/https?:\/\/\S+/)![0]).searchParams.get('token')!;

beforeEach(async () => {
  await resetDb();
  devOutbox.length = 0;
});

describe('signup & email verification', () => {
  it('signs up, sends a verification email and verifies', async () => {
    const res = await api().post('/api/auth/signup').send({ name: 'Mandeep', email: 'NEW@Example.com', password: 'secret123' });
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('new@example.com');
    expect(res.body.user.emailVerified).toBe(false);
    expect(res.body.plan).toBe('FREE');
    expect(cookieOf(res)).toBeTruthy();
    const raw = (res.headers['set-cookie'] as unknown as string[]).join(';');
    expect(raw).toMatch(/HttpOnly/i);

    // unverified users cannot create links
    const blocked = await api().post('/api/links').set(auth(res.body.accessToken)).send({ url: 'https://example.com' });
    expect(blocked.status).toBe(403);

    const token = tokenFromOutbox('verify-email');
    expect((await api().post('/api/auth/verify-email').send({ token })).status).toBe(200);
    expect((await api().post('/api/auth/verify-email').send({ token })).status).toBe(400); // single use
    const me = await api().get('/api/auth/me').set(auth(res.body.accessToken));
    expect(me.body.user.emailVerified).toBe(true);
  });

  it('rejects duplicate emails and weak passwords', async () => {
    await api().post('/api/auth/signup').send({ name: 'A', email: 'a@example.com', password: 'secret123' });
    expect((await api().post('/api/auth/signup').send({ name: 'B', email: 'a@example.com', password: 'secret123' })).status).toBe(409);
    expect((await api().post('/api/auth/signup').send({ name: 'C', email: 'c@example.com', password: 'short' })).status).toBe(400);
    expect((await api().post('/api/auth/signup').send({ name: 'C', email: 'c@example.com', password: 'lettersonly' })).status).toBe(400);
  });
});

describe('login, refresh rotation, logout', () => {
  it('logs in with correct credentials only', async () => {
    const u = await makeUser();
    expect((await api().post('/api/auth/login').send({ email: u.email, password: 'wrong-pass1' })).status).toBe(401);
    expect((await api().post('/api/auth/login').send({ email: 'nobody@x.dev', password: 'wrong-pass1' })).status).toBe(401);
    expect((await api().get('/api/auth/me').set(auth(u.token))).status).toBe(200);
    expect((await api().get('/api/auth/me').set(auth('garbage'))).status).toBe(401);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const u = await makeUser();
    const c1 = cookieOf({ headers: { 'set-cookie': u.cookie } });
    const r1 = await api().post('/api/auth/refresh').set('Cookie', c1);
    expect(r1.status).toBe(200);
    const c2 = cookieOf(r1);
    expect(c2).not.toBe(c1);
    // replaying the old token is detected and kills the whole family
    expect((await api().post('/api/auth/refresh').set('Cookie', c1)).status).toBe(401);
    expect((await api().post('/api/auth/refresh').set('Cookie', c2)).status).toBe(401);
    const log = await prisma.auditLog.findFirst({ where: { action: 'auth.refresh_reuse_detected' } });
    expect(log).toBeTruthy();
  });

  it('logout revokes the session', async () => {
    const u = await makeUser();
    const c1 = cookieOf({ headers: { 'set-cookie': u.cookie } });
    expect((await api().post('/api/auth/logout').set(auth(u.token))).status).toBe(200);
    expect((await api().post('/api/auth/refresh').set('Cookie', c1)).status).toBe(401);
  });

  it('suspended users cannot use their access token', async () => {
    const u = await makeUser();
    await prisma.user.update({ where: { id: u.user.id }, data: { status: 'SUSPENDED' } });
    expect((await api().get('/api/auth/me').set(auth(u.token))).status).toBe(401);
  });
});

describe('password reset', () => {
  it('does not reveal accounts and resets with a valid token', async () => {
    const u = await makeUser();
    const r1 = await api().post('/api/auth/forgot-password').send({ email: 'missing@example.com' });
    const r2 = await api().post('/api/auth/forgot-password').send({ email: u.email });
    expect(r1.body).toEqual(r2.body);
    const token = tokenFromOutbox('reset-password');
    expect((await api().post('/api/auth/reset-password').send({ token, password: 'brandnew123' })).status).toBe(200);
    expect((await api().post('/api/auth/login').send({ email: u.email, password: 'brandnew123' })).status).toBe(200);
    expect((await api().post('/api/auth/reset-password').send({ token, password: 'another123' })).status).toBe(400);
    // old sessions were revoked
    const c1 = cookieOf({ headers: { 'set-cookie': u.cookie } });
    expect((await api().post('/api/auth/refresh').set('Cookie', c1)).status).toBe(401);
  });
});
