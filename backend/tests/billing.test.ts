import crypto from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, auth, makeUser, resetDb } from './helpers';
import { prisma } from '../src/lib/prisma';

beforeEach(resetDb);
const hmac = (secret: string, data: string | Buffer) => crypto.createHmac('sha256', secret).update(data).digest('hex');

describe('billing (Razorpay signature handling, no network)', () => {
  it('activates a plan only after a valid checkout signature', async () => {
    const u = await makeUser();
    await prisma.payment.create({ data: { userId: u.user.id, plan: 'PRO', amount: 79900, razorpayOrderId: 'order_test_1' } });
    const bad = await api().post('/api/billing/verify').set(auth(u.token)).send({ orderId: 'order_test_1', paymentId: 'pay_1', signature: 'f'.repeat(64) });
    expect(bad.status).toBe(400);
    expect((await api().get('/api/auth/me').set(auth(u.token))).body.plan).toBe('FREE');

    await prisma.payment.update({ where: { razorpayOrderId: 'order_test_1' }, data: { status: 'CREATED' } });
    const ok = await api().post('/api/billing/verify').set(auth(u.token)).send({ orderId: 'order_test_1', paymentId: 'pay_1', signature: hmac('test_razorpay_secret', 'order_test_1|pay_1') });
    expect(ok.status).toBe(200);
    expect((await api().get('/api/auth/me').set(auth(u.token))).body.plan).toBe('PRO');
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { userId: u.user.id } });
    expect(sub.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
  });

  it("cannot verify someone else's order", async () => {
    const a = await makeUser();
    const b = await makeUser();
    await prisma.payment.create({ data: { userId: a.user.id, plan: 'BUSINESS', amount: 249900, razorpayOrderId: 'order_a' } });
    const r = await api().post('/api/billing/verify').set(auth(b.token)).send({ orderId: 'order_a', paymentId: 'pay_x', signature: hmac('test_razorpay_secret', 'order_a|pay_x') });
    expect(r.status).toBe(400);
  });

  it('processes signed webhooks idempotently and rejects unsigned ones', async () => {
    const u = await makeUser();
    await prisma.payment.create({ data: { userId: u.user.id, plan: 'BUSINESS', amount: 249900, razorpayOrderId: 'order_wh' } });
    const payload = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_wh', order_id: 'order_wh' } } } });
    expect((await api().post('/api/billing/webhook').set('Content-Type', 'application/json').set('X-Razorpay-Signature', 'nope').send(payload)).status).toBe(400);
    for (let i = 0; i < 2; i++) {
      const r = await api().post('/api/billing/webhook').set('Content-Type', 'application/json').set('X-Razorpay-Signature', hmac('test_webhook_secret', payload)).send(payload);
      expect(r.status).toBe(200);
    }
    expect((await prisma.payment.findUniqueOrThrow({ where: { razorpayOrderId: 'order_wh' } })).status).toBe('PAID');
    expect((await api().get('/api/auth/me').set(auth(u.token))).body.plan).toBe('BUSINESS');
  });
});
