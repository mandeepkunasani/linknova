import { Router } from 'express';
import axios from 'axios';
import { z } from 'zod';
import { env, features } from '../config/env';
import { PLANS } from '../config/plans';
import { prisma } from '../lib/prisma';
import { randomToken } from '../lib/crypto';
import { badRequest, conflict, unauthorized, unavailable, notFound } from '../lib/errors';
import { body } from '../middleware/validate';
import { rateLimit } from '../middleware/rateLimit';
import { loadAuthUser, requireAuth } from '../middleware/auth';
import {
  REFRESH_COOKIE, clearRefreshCookie, consumeEmailToken, createSession, dummyCompare, hashPassword, publicUser,
  revokeAllSessions, revokeSession, rotateRefreshToken, sendPasswordReset, sendVerification, setRefreshCookie, verifyPassword,
} from '../services/auth.service';
import { audit } from '../services/audit.service';

const r = Router();

const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Password must contain letters and numbers');
const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);

const authLimiter = rateLimit({ name: 'auth', windowSeconds: 60, max: 20 });
const emailLimiter = rateLimit({ name: 'auth-email', windowSeconds: 900, max: 10, key: (req) => String(req.body?.email ?? '').toLowerCase() || req.ip || 'x' });

async function sessionPayload(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const auth = await loadAuthUser(userId);
  return { user: publicUser(user, auth?.plan), plan: auth?.plan ?? 'FREE', limits: auth?.limits ?? PLANS.FREE };
}

r.post('/signup', authLimiter, body(z.object({ name: z.string().trim().min(1, 'Name is required').max(80), email, password })), async (req, res) => {
  const { name, email: mail, password: pw } = req.body;
  const exists = await prisma.user.findUnique({ where: { email: mail } });
  if (exists) throw conflict('An account with this email already exists');
  const user = await prisma.user.create({
    data: { name, email: mail, passwordHash: await hashPassword(pw), subscription: { create: { plan: 'FREE' } } },
  });
  await sendVerification(user);
  const { accessToken, refreshToken } = await createSession(user.id, req);
  setRefreshCookie(res, refreshToken);
  await audit(req, 'auth.signup', { actorId: user.id });
  res.status(201).json({ accessToken, ...(await sessionPayload(user.id)) });
});

r.post('/login', authLimiter, emailLimiter, body(z.object({ email, password: z.string().min(1).max(128) })), async (req, res) => {
  const user = await prisma.user.findUnique({ where: { email: req.body.email } });
  if (!user || !user.passwordHash) {
    await dummyCompare(req.body.password);
    if (user && !user.passwordHash) throw unauthorized('This account uses Google sign-in. Continue with Google or reset your password.');
    throw unauthorized('Incorrect email or password');
  }
  if (!(await verifyPassword(req.body.password, user.passwordHash))) {
    await audit(req, 'auth.login_failed', { actorId: user.id });
    throw unauthorized('Incorrect email or password');
  }
  if (user.status !== 'ACTIVE') throw unauthorized('This account has been suspended');
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  const { accessToken, refreshToken } = await createSession(user.id, req);
  setRefreshCookie(res, refreshToken);
  await audit(req, 'auth.login', { actorId: user.id });
  res.json({ accessToken, ...(await sessionPayload(user.id)) });
});

r.post('/refresh', rateLimit({ name: 'refresh', windowSeconds: 60, max: 60 }), async (req, res) => {
  try {
    const next = await rotateRefreshToken(req.cookies?.[REFRESH_COOKIE], req);
    setRefreshCookie(res, next.refreshToken);
    res.json({ accessToken: next.accessToken, ...(await sessionPayload(next.session.userId)) });
  } catch (e) {
    clearRefreshCookie(res);
    throw e;
  }
});

r.post('/logout', requireAuth, async (req, res) => {
  if (req.user?.sessionId) await revokeSession(req.user.sessionId);
  clearRefreshCookie(res);
  res.json({ ok: true });
});

r.post('/logout-all', requireAuth, async (req, res) => {
  await revokeAllSessions(req.user!.id);
  clearRefreshCookie(res);
  await audit(req, 'auth.logout_all');
  res.json({ ok: true });
});

r.get('/me', requireAuth, async (req, res) => {
  res.json(await sessionPayload(req.user!.id));
});

r.patch('/me', requireAuth, body(z.object({ name: z.string().trim().min(1).max(80).optional(), avatarUrl: z.string().url().max(500).nullable().optional() })), async (req, res) => {
  await prisma.user.update({ where: { id: req.user!.id }, data: req.body });
  res.json(await sessionPayload(req.user!.id));
});

r.post('/change-password', requireAuth, body(z.object({ currentPassword: z.string().optional(), newPassword: password })), async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (user.passwordHash) {
    if (!req.body.currentPassword || !(await verifyPassword(req.body.currentPassword, user.passwordHash))) throw badRequest('Current password is incorrect');
  }
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(req.body.newPassword) } });
  await revokeAllSessions(user.id, req.user!.sessionId, 'password_changed');
  await audit(req, 'auth.password_changed');
  res.json({ ok: true });
});

r.post('/verify-email', authLimiter, body(z.object({ token: z.string().min(10).max(200) })), async (req, res) => {
  const token = await consumeEmailToken(req.body.token, 'EMAIL_VERIFY');
  await prisma.user.update({ where: { id: token.userId }, data: { emailVerified: true, emailVerifiedAt: new Date() } });
  await audit(req, 'auth.email_verified', { actorId: token.userId });
  res.json({ ok: true });
});

r.post('/resend-verification', requireAuth, rateLimit({ name: 'resend', windowSeconds: 600, max: 3, key: (req) => req.user!.id }), async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (user.emailVerified) return res.json({ ok: true, alreadyVerified: true });
  await sendVerification(user);
  res.json({ ok: true });
});

r.post('/forgot-password', authLimiter, emailLimiter, body(z.object({ email })), async (req, res) => {
  const user = await prisma.user.findUnique({ where: { email: req.body.email } });
  if (user && user.status === 'ACTIVE') await sendPasswordReset(user);
  // Same response either way: do not reveal which emails are registered.
  res.json({ ok: true, message: 'If an account exists for that email, a reset link has been sent.' });
});

r.post('/reset-password', authLimiter, body(z.object({ token: z.string().min(10).max(200), password })), async (req, res) => {
  const token = await consumeEmailToken(req.body.token, 'PASSWORD_RESET');
  await prisma.user.update({ where: { id: token.userId }, data: { passwordHash: await hashPassword(req.body.password), emailVerified: true } });
  await revokeAllSessions(token.userId, undefined, 'password_reset');
  await audit(req, 'auth.password_reset', { actorId: token.userId });
  res.json({ ok: true });
});

r.get('/sessions', requireAuth, async (req, res) => {
  const sessions = await prisma.userSession.findMany({
    where: { userId: req.user!.id, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, userAgent: true, createdAt: true, lastUsedAt: true, expiresAt: true },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ sessions: sessions.map((s) => ({ ...s, current: s.id === req.user!.sessionId })) });
});

r.delete('/sessions/:id', requireAuth, async (req, res) => {
  const s = await prisma.userSession.findFirst({ where: { id: String(req.params.id), userId: req.user!.id } });
  if (!s) throw notFound('Session not found');
  await revokeSession(s.id, 'revoked_by_user');
  res.json({ ok: true });
});

// ───────────── Google OAuth (authorization code flow) ─────────────

r.get('/providers', (_req, res) => {
  res.json({ google: features.google, emailDelivery: features.smtp ? 'smtp' : 'dev-outbox' });
});

r.get('/google', (req, res) => {
  if (!features.google) throw unavailable('Google sign-in is not configured on this server');
  const state = randomToken(16);
  res.cookie('ln_oauth_state', state, { httpOnly: true, secure: env.COOKIE_SECURE, sameSite: 'lax', maxAge: 10 * 60 * 1000, path: '/api/auth' });
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: env.GOOGLE_REDIRECT_URI ?? `${env.API_URL}/api/auth/google/callback`,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});

r.get('/google/callback', async (req, res) => {
  const fail = (reason: string) => res.redirect(`${env.APP_URL}/login?error=${encodeURIComponent(reason)}`);
  if (!features.google) return fail('Google sign-in is not configured');
  const { code, state } = req.query as Record<string, string | undefined>;
  if (!code || !state || state !== req.cookies?.ln_oauth_state) return fail('Sign-in session expired, please try again');
  res.clearCookie('ln_oauth_state', { path: '/api/auth' });
  try {
    const tokenRes = await axios.post(
      'https://oauth2.googleapis.com/token',
      new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID!,
        client_secret: env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: env.GOOGLE_REDIRECT_URI ?? `${env.API_URL}/api/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
      { timeout: 8000 },
    );
    const info = (await axios.get('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokenRes.data.access_token}` }, timeout: 8000 })).data as {
      sub: string; email: string; email_verified: boolean; name?: string; picture?: string;
    };
    if (!info.email || !info.email_verified) return fail('Your Google email is not verified');
    const mail = info.email.toLowerCase();
    let user = await prisma.user.findFirst({ where: { OR: [{ googleId: info.sub }, { email: mail }] } });
    if (user) {
      if (user.status !== 'ACTIVE') return fail('This account has been suspended');
      user = await prisma.user.update({
        where: { id: user.id },
        data: { googleId: info.sub, emailVerified: true, emailVerifiedAt: user.emailVerifiedAt ?? new Date(), avatarUrl: user.avatarUrl ?? info.picture, lastLoginAt: new Date() },
      });
    } else {
      user = await prisma.user.create({
        data: { email: mail, name: info.name ?? mail.split('@')[0], googleId: info.sub, avatarUrl: info.picture, emailVerified: true, emailVerifiedAt: new Date(), lastLoginAt: new Date(), subscription: { create: { plan: 'FREE' } } },
      });
    }
    const { refreshToken } = await createSession(user.id, req);
    setRefreshCookie(res, refreshToken);
    await audit(req, 'auth.google_login', { actorId: user.id });
    res.redirect(`${env.APP_URL}/auth/callback`);
  } catch {
    return fail('Google sign-in failed');
  }
});

export default r;
