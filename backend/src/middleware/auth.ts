import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { PLANS, type PlanFeature, type PlanLimits } from '../config/plans';
import { prisma } from '../lib/prisma';
import { forbidden, planLimit, unauthorized } from '../lib/errors';
import type { Plan, Role } from '../generated/prisma/client';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  emailVerified: boolean;
  plan: Plan;
  limits: PlanLimits;
  sessionId?: string;
  apiKeyId?: string;
  apiScopes?: string[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

interface AccessPayload {
  sub: string;
  sid: string;
}

/** Loads the user and their *server-side* subscription. Plan is never taken from the client. */
export async function loadAuthUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, role: true, status: true, emailVerified: true, subscription: { select: { plan: true, status: true, currentPeriodEnd: true } } },
  });
  if (!user || user.status !== 'ACTIVE') return null;
  const sub = user.subscription;
  const active = sub && sub.status === 'ACTIVE' && (!sub.currentPeriodEnd || sub.currentPeriodEnd > new Date());
  const plan: Plan = active ? sub.plan : 'FREE';
  return { id: user.id, email: user.email, name: user.name, role: user.role, emailVerified: user.emailVerified, plan, limits: PLANS[plan] } satisfies AuthUser;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw unauthorized();
  let payload: AccessPayload;
  try {
    payload = jwt.verify(header.slice(7), env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as AccessPayload;
  } catch {
    throw unauthorized('Session expired');
  }
  const user = await loadAuthUser(payload.sub);
  if (!user) throw unauthorized('Account unavailable');
  req.user = { ...user, sessionId: payload.sid };
  next();
}

export function requireRole(role: Role) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) throw unauthorized();
    if (req.user.role !== role) throw forbidden();
    next();
  };
}

export function requireVerified(req: Request, _res: Response, next: NextFunction) {
  if (env.REQUIRE_EMAIL_VERIFICATION && req.user && !req.user.emailVerified && !req.user.apiKeyId) {
    throw forbidden('Please verify your email address first');
  }
  next();
}

/** Backend plan enforcement for boolean features. */
export function requireFeature(feature: PlanFeature, label: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) throw unauthorized();
    if (!req.user.limits[feature]) throw planLimit(`${label} is not available on the ${req.user.limits.name} plan`, { feature, plan: req.user.plan });
    next();
  };
}
