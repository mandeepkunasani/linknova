import { Router, type Request } from 'express';
import { z } from 'zod';
import { env, features } from '../config/env';
import { PLANS } from '../config/plans';
import { prisma } from '../lib/prisma';
import { badRequest } from '../lib/errors';
import { logger } from '../lib/logger';
import { body } from '../middleware/validate';
import { requireAuth } from '../middleware/auth';
import { createOrder, markOrderPaid, verifyCheckoutSignature, verifyWebhookSignature } from '../services/billing.service';
import { monthlyUsage } from '../services/link.service';
import { audit } from '../services/audit.service';

const r = Router();

r.get('/plans', (_req, res) => res.json({ plans: PLANS, paymentsEnabled: features.razorpay }));

r.get('/', requireAuth, async (req, res) => {
  const userId = req.user!.id;
  const [sub, payments, used, domains, qr, keys] = await Promise.all([
    prisma.subscription.findUnique({ where: { userId } }),
    prisma.payment.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20 }),
    monthlyUsage(userId),
    prisma.customDomain.count({ where: { userId } }),
    prisma.qRCode.count({ where: { userId } }),
    prisma.aPIKey.count({ where: { userId, revokedAt: null } }),
  ]);
  res.json({
    plan: req.user!.plan,
    limits: req.user!.limits,
    subscription: sub,
    usage: { linksThisMonth: used, domains, qrCodes: qr, apiKeys: keys },
    payments,
    plans: PLANS,
    paymentsEnabled: features.razorpay,
    razorpayKeyId: features.razorpay ? env.RAZORPAY_KEY_ID : null,
  });
});

r.post('/checkout', requireAuth, body(z.object({ plan: z.enum(['PRO', 'BUSINESS']) })), async (req, res) => {
  res.status(201).json(await createOrder(req.user!.id, req.body.plan));
});

r.post('/verify', requireAuth, body(z.object({ orderId: z.string(), paymentId: z.string(), signature: z.string() })), async (req, res) => {
  const { orderId, paymentId, signature } = req.body;
  const payment = await prisma.payment.findUnique({ where: { razorpayOrderId: orderId } });
  if (!payment || payment.userId !== req.user!.id) throw badRequest('Unknown order');
  if (!verifyCheckoutSignature(orderId, paymentId, signature)) {
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'FAILED' } });
    throw badRequest('Payment signature verification failed');
  }
  await markOrderPaid(orderId, paymentId);
  await audit(req, 'billing.payment_verified', { entityType: 'Payment', entityId: payment.id });
  res.json({ ok: true });
});

r.post('/cancel', requireAuth, async (req, res) => {
  const sub = await prisma.subscription.findUnique({ where: { userId: req.user!.id } });
  if (!sub || sub.plan === 'FREE') throw badRequest('You are on the free plan');
  await prisma.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: true } });
  await audit(req, 'billing.cancel_scheduled');
  res.json({ ok: true, endsAt: sub.currentPeriodEnd });
});

r.post('/resume', requireAuth, async (req, res) => {
  await prisma.subscription.updateMany({ where: { userId: req.user!.id }, data: { cancelAtPeriodEnd: false } });
  res.json({ ok: true });
});

/** Razorpay webhook: configure `payment.captured` / `order.paid` to POST here. */
r.post('/webhook', async (req: Request & { rawBody?: Buffer }, res) => {
  const sig = req.headers['x-razorpay-signature'];
  if (typeof sig !== 'string' || !req.rawBody || !verifyWebhookSignature(req.rawBody, sig)) return res.status(400).json({ error: { message: 'Invalid signature' } });
  const event = req.body?.event as string | undefined;
  const payment = req.body?.payload?.payment?.entity;
  try {
    if ((event === 'payment.captured' || event === 'order.paid') && payment?.order_id) await markOrderPaid(payment.order_id, payment.id);
    if (event === 'payment.failed' && payment?.order_id) await prisma.payment.updateMany({ where: { razorpayOrderId: payment.order_id, status: 'CREATED' }, data: { status: 'FAILED' } });
  } catch (e) {
    logger.warn('webhook handling failed', { error: (e as Error).message });
  }
  res.json({ ok: true });
});

export default r;
