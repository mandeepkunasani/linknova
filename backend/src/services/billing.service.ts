import crypto from 'node:crypto';
import axios from 'axios';
import { env, features } from '../config/env';
import { PLANS } from '../config/plans';
import { prisma } from '../lib/prisma';
import { badRequest, unavailable } from '../lib/errors';
import type { Plan } from '../generated/prisma/client';
import { notify } from './notification.service';

const PERIOD_MS = 30 * 86_400_000;

export async function createOrder(userId: string, plan: Plan) {
  if (!features.razorpay) throw unavailable('Payments are not configured on this server (set RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)');
  if (plan === 'FREE') throw badRequest('The free plan does not need checkout');
  const amount = PLANS[plan].priceInr * 100; // paise — price is decided server-side only
  const res = await axios.post(
    'https://api.razorpay.com/v1/orders',
    { amount, currency: 'INR', receipt: `ln_${Date.now()}`, notes: { userId, plan } },
    { auth: { username: env.RAZORPAY_KEY_ID!, password: env.RAZORPAY_KEY_SECRET! }, timeout: 10000 },
  );
  const order = res.data as { id: string; amount: number; currency: string };
  await prisma.payment.create({ data: { userId, plan, amount: order.amount, currency: order.currency, razorpayOrderId: order.id } });
  return { orderId: order.id, amount: order.amount, currency: order.currency, keyId: env.RAZORPAY_KEY_ID, plan };
}

export function verifyCheckoutSignature(orderId: string, paymentId: string, signature: string) {
  if (!env.RAZORPAY_KEY_SECRET) return false;
  const expected = crypto.createHmac('sha256', env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
  return expected.length === signature.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

export function verifyWebhookSignature(raw: Buffer, signature: string) {
  if (!env.RAZORPAY_WEBHOOK_SECRET) return false;
  const expected = crypto.createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex');
  return expected.length === signature.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

/** Idempotently marks an order paid and activates/extends the plan. */
export async function markOrderPaid(orderId: string, paymentId: string) {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({ where: { razorpayOrderId: orderId } });
    if (!payment) throw badRequest('Unknown order');
    if (payment.status === 'PAID') return payment;
    const sub = await tx.subscription.findUnique({ where: { userId: payment.userId } });
    const now = new Date();
    const start = sub && sub.plan === payment.plan && sub.currentPeriodEnd && sub.currentPeriodEnd > now ? sub.currentPeriodEnd : now;
    const s = await tx.subscription.upsert({
      where: { userId: payment.userId },
      create: { userId: payment.userId, plan: payment.plan, status: 'ACTIVE', currentPeriodStart: now, currentPeriodEnd: new Date(start.getTime() + PERIOD_MS) },
      update: { plan: payment.plan, status: 'ACTIVE', currentPeriodStart: now, currentPeriodEnd: new Date(start.getTime() + PERIOD_MS), cancelAtPeriodEnd: false },
    });
    const updated = await tx.payment.update({ where: { id: payment.id }, data: { status: 'PAID', razorpayPaymentId: paymentId, subscriptionId: s.id } });
    void notify(payment.userId, 'billing.paid', `You're on ${PLANS[payment.plan].name}`, `Payment received. Your ${PLANS[payment.plan].name} plan is active until ${s.currentPeriodEnd?.toDateString()}.`);
    return updated;
  });
}
