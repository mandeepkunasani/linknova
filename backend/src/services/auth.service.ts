import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { hashIp, randomToken, sha256 } from '../lib/crypto';
import { unauthorized, badRequest } from '../lib/errors';
import { emails } from '../lib/mailer';
import { audit } from './audit.service';
import type { TokenType } from '../generated/prisma/client';

export const REFRESH_COOKIE = 'ln_rt';
const DAY = 86_400_000;

export function signAccessToken(userId: string, sessionId: string) {
  return jwt.sign({ sub: userId, sid: sessionId }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
  });
}

export function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE || env.COOKIE_SAMESITE === 'none',
    sameSite: env.COOKIE_SAMESITE,
    path: '/api/auth',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * DAY,
  });
}

export function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, { path: '/api/auth', sameSite: env.COOKIE_SAMESITE, secure: env.COOKIE_SECURE || env.COOKIE_SAMESITE === 'none' });
}

/** Creates a new session (refresh token) — optionally continuing an existing rotation family. */
export async function createSession(userId: string, req: Request, familyId?: string) {
  const raw = randomToken(48);
  const session = await prisma.userSession.create({
    data: {
      userId,
      refreshTokenHash: sha256(raw),
      familyId: familyId ?? randomToken(16),
      userAgent: req.headers['user-agent']?.slice(0, 255) ?? null,
      ipHash: hashIp(req.ip),
      expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * DAY),
    },
  });
  return { session, refreshToken: raw, accessToken: signAccessToken(userId, session.id) };
}

/**
 * Refresh-token rotation with reuse detection: every refresh revokes the presented token and
 * issues a new one in the same family. Presenting an already-rotated token revokes the entire family.
 */
export async function rotateRefreshToken(raw: string | undefined, req: Request) {
  if (!raw) throw unauthorized('No session');
  const session = await prisma.userSession.findUnique({ where: { refreshTokenHash: sha256(raw) }, include: { user: { select: { status: true } } } });
  if (!session) throw unauthorized('Invalid session');
  if (session.revokedAt) {
    if (session.revokedReason === 'rotated') {
      await prisma.userSession.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'reuse_detected' } });
      await audit(req, 'auth.refresh_reuse_detected', { actorId: session.userId, entityType: 'UserSession', entityId: session.id });
    }
    throw unauthorized('Session revoked');
  }
  if (session.expiresAt < new Date()) throw unauthorized('Session expired');
  if (session.user.status !== 'ACTIVE') throw unauthorized('Account unavailable');

  const next = await createSession(session.userId, req, session.familyId);
  // Conditional update guards against two concurrent refreshes both succeeding.
  const revoked = await prisma.userSession.updateMany({
    where: { id: session.id, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: 'rotated', replacedById: next.session.id, lastUsedAt: new Date() },
  });
  if (revoked.count === 0) {
    await prisma.userSession.update({ where: { id: next.session.id }, data: { revokedAt: new Date(), revokedReason: 'race' } });
    throw unauthorized('Session revoked');
  }
  return next;
}

export async function revokeSession(sessionId: string, reason = 'logout') {
  await prisma.userSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
}

export async function revokeAllSessions(userId: string, exceptSessionId?: string, reason = 'logout_all') {
  await prisma.userSession.updateMany({ where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) }, data: { revokedAt: new Date(), revokedReason: reason } });
}

export async function createEmailToken(userId: string, type: TokenType, ttlMs: number) {
  const raw = randomToken(32);
  await prisma.emailToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: new Date() } }); // invalidate older tokens
  await prisma.emailToken.create({ data: { userId, type, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + ttlMs) } });
  return raw;
}

export async function consumeEmailToken(raw: string, type: TokenType) {
  const token = await prisma.emailToken.findUnique({ where: { tokenHash: sha256(raw) } });
  if (!token || token.type !== type || token.usedAt || token.expiresAt < new Date()) throw badRequest('This link is invalid or has expired');
  const claimed = await prisma.emailToken.updateMany({ where: { id: token.id, usedAt: null }, data: { usedAt: new Date() } });
  if (claimed.count === 0) throw badRequest('This link is invalid or has expired');
  return token;
}

export async function sendVerification(user: { id: string; email: string; name: string }) {
  const token = await createEmailToken(user.id, 'EMAIL_VERIFY', DAY);
  await emails.verify(user.email, user.name, `${env.APP_URL}/verify-email?token=${token}`);
}

export async function sendPasswordReset(user: { id: string; email: string; name: string }) {
  const token = await createEmailToken(user.id, 'PASSWORD_RESET', 60 * 60 * 1000);
  await emails.reset(user.email, user.name, `${env.APP_URL}/reset-password?token=${token}`);
}

export const hashPassword = (p: string) => bcrypt.hash(p, 12);
export const verifyPassword = (p: string, h: string) => bcrypt.compare(p, h);

// A real bcrypt hash used to equalise timing when the email does not exist.
const DUMMY_HASH = bcrypt.hashSync('linknova-timing-equaliser', 12);
export const dummyCompare = (p: string) => bcrypt.compare(p, DUMMY_HASH).catch(() => false);

export function publicUser(u: { id: string; email: string; name: string; role: string; emailVerified: boolean; avatarUrl?: string | null; createdAt?: Date; passwordHash?: string | null; googleId?: string | null }, plan?: string) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    emailVerified: u.emailVerified,
    avatarUrl: u.avatarUrl ?? null,
    createdAt: u.createdAt,
    hasPassword: Boolean(u.passwordHash),
    googleLinked: Boolean(u.googleId),
    plan,
  };
}
