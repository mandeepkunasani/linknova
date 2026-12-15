import { useState } from 'react';
import { toast } from 'sonner';
import { Check, CreditCard, Info, Minus } from 'lucide-react';
import { Badge, Button, Card, CardHeader, Skeleton, cn } from '../../components/ui';
import { api, errorMessage, refreshAccessToken } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { fmt, fmtDate, fmtDateTime } from '../../lib/format';
import { useAuth } from '../../store/auth';
import type { Plan, PlanLimits } from '../../lib/types';

interface BillingData {
  plan: Plan; limits: PlanLimits; plans: Record<Plan, PlanLimits>; paymentsEnabled: boolean; razorpayKeyId: string | null;
  subscription: { plan: Plan; status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
  usage: { linksThisMonth: number; domains: number; qrCodes: number; apiKeys: number };
  payments: { id: string; plan: Plan; amount: number; currency: string; status: string; createdAt: string; razorpayPaymentId: string | null }[];
}

declare global { interface Window { Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (e: string, cb: (r: unknown) => void) => void } } }

function loadRazorpay() {
  return new Promise<boolean>((resolve) => {
    if (window.Razorpay) return resolve(true);
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

const FEATURES: [string, (l: PlanLimits) => string | boolean][] = [
  ['Links per month', (l) => fmt(l.linksPerMonth)],
  ['Custom aliases', (l) => l.customAliases],
  ['Password-protected links', (l) => l.passwordProtection],
  ['Analytics', (l) => (l.advancedAnalytics ? 'Advanced' : 'Basic')],
  ['Analytics history', (l) => `${l.analyticsRetentionDays} days`],
  ['CSV exports', (l) => l.csvExport],
  ['Saved QR codes', (l) => fmt(l.maxQrCodes)],
  ['QR brand logos', (l) => l.qrLogos],
  ['Campaigns & comparisons', (l) => l.campaigns],
  ['Custom domains', (l) => (l.customDomains ? String(l.customDomains) : false)],
  ['Bulk creation', (l) => (l.bulkCreate ? `${l.bulkMax}/batch` : false)],
  ['API access', (l) => (l.apiAccess ? `${l.apiRequestsPerMinute} req/min` : false)],
];

export default function Billing() {
  const { data, loading, reload } = useApi<BillingData>('/billing');
  const user = useAuth((s) => s.user);
  const [busy, setBusy] = useState<string | null>(null);

  async function upgrade(plan: Plan) {
    setBusy(plan);
    try {
      const { data: order } = await api.post('/billing/checkout', { plan });
      if (!(await loadRazorpay()) || !window.Razorpay) throw new Error('Could not load Razorpay Checkout');
      const rz = new window.Razorpay({
        key: order.keyId, amount: order.amount, currency: order.currency, order_id: order.orderId, name: 'LinkNova', description: `${plan} plan · 30 days`,
        prefill: { name: user?.name, email: user?.email }, theme: { color: '#6366f1' },
        handler: async (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          try {
            await api.post('/billing/verify', { orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature });
            await refreshAccessToken();
            toast.success(`You're on ${plan} now`);
            reload();
          } catch (e) {
            toast.error(errorMessage(e));
          }
        },
        modal: { ondismiss: () => setBusy(null) },
      });
      rz.on('payment.failed', () => toast.error('Payment failed — you have not been charged'));
      rz.open();
    } catch (e) {
      toast.error(e instanceof Error && !('isAxiosError' in e) ? e.message : errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  if (loading && !data) return <Skeleton className="h-96" />;
  if (!data) return null;
  const order: Plan[] = ['FREE', 'PRO', 'BUSINESS'];
  return (
    <div className="space-y-6">
      <div className="animate-slide-up"><h1 className="text-xl font-semibold">Billing</h1><p className="mt-1 text-sm muted">Your plan is checked on the server for every request — upgrades apply immediately.</p></div>
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2"><span className="text-lg font-semibold">{data.limits.name} plan</span><Badge tone={data.plan === 'FREE' ? 'gray' : 'green'} dot>{data.subscription?.status.toLowerCase() ?? 'active'}</Badge></div>
            <p className="mt-1 text-sm muted">{data.plan === 'FREE' ? 'Free forever.' : data.subscription?.cancelAtPeriodEnd ? `Ends ${fmtDate(data.subscription.currentPeriodEnd)} — you'll return to Free.` : `Paid through ${fmtDate(data.subscription?.currentPeriodEnd)}. Renew anytime to extend.`}</p>
          </div>
          {data.plan !== 'FREE' && (data.subscription?.cancelAtPeriodEnd ? <Button variant="outline" onClick={async () => { await api.post('/billing/resume'); reload(); }}>Keep plan</Button> : <Button variant="ghost" onClick={async () => { try { await api.post('/billing/cancel'); toast.success('Your plan will not renew'); reload(); } catch (e) { toast.error(errorMessage(e)); } }}>Don't renew</Button>)}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[['Links this month', data.usage.linksThisMonth, data.limits.linksPerMonth], ['QR codes', data.usage.qrCodes, data.limits.maxQrCodes], ['Domains', data.usage.domains, data.limits.customDomains], ['Active API keys', data.usage.apiKeys, data.limits.apiAccess ? 10 : 0]].map(([label, used, max]) => (
            <div key={label as string}>
              <div className="text-xs muted">{label}</div>
              <div className="mt-1 text-sm font-semibold tabular-nums">{fmt(used as number)} <span className="font-normal muted">/ {fmt(max as number)}</span></div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.07]"><div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, ((used as number) / Math.max(1, max as number)) * 100)}%` }} /></div>
            </div>
          ))}
        </div>
      </Card>

      {!data.paymentsEnabled && <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300"><Info className="mt-0.5 h-4 w-4 shrink-0" /> Online payments aren't configured on this server. Set <code className="mono">RAZORPAY_KEY_ID</code> and <code className="mono">RAZORPAY_KEY_SECRET</code> (test mode keys work) to enable checkout. Admins can also change plans from the admin panel.</p>}

      <div className="grid gap-4 lg:grid-cols-3">
        {order.map((p) => {
          const l = data.plans[p];
          const current = data.plan === p;
          return (
            <Card key={p} className={cn('relative flex flex-col p-6', p === 'PRO' && 'border-brand-500/60 ring-4 ring-brand-500/10')}>
              {p === 'PRO' && <Badge tone="brand" className="absolute -top-2.5 left-6">Most popular</Badge>}
              <h3 className="font-semibold">{l.name}</h3>
              <div className="mt-2 flex items-baseline gap-1"><span className="text-3xl font-semibold tracking-tight">₹{fmt(l.priceInr)}</span><span className="text-sm muted">/ 30 days</span></div>
              <ul className="mt-5 flex-1 space-y-2.5 text-sm">
                {FEATURES.map(([label, get]) => {
                  const v = get(l);
                  return <li key={label} className={cn('flex items-center gap-2', v === false && 'muted')}>{v === false ? <Minus className="h-4 w-4" /> : <Check className="h-4 w-4 text-emerald-500" />}<span>{label}{typeof v === 'string' && <span className="ml-1 font-medium">· {v}</span>}</span></li>;
                })}
              </ul>
              <div className="mt-6">
                {current ? <Button variant="outline" className="w-full" disabled>Current plan</Button> : p === 'FREE' ? <p className="text-center text-xs muted">Paid plans return to Free when they end.</p> : (
                  <Button className="w-full" variant={p === 'PRO' ? 'primary' : 'secondary'} loading={busy === p} disabled={!data.paymentsEnabled} icon={<CreditCard className="h-4 w-4" />} onClick={() => upgrade(p)}>{order.indexOf(p) > order.indexOf(data.plan) ? 'Upgrade' : 'Switch'} to {l.name}</Button>
                )}
              </div>
            </Card>
          );
        })}
      </div>
      <p className="text-xs muted">Team collaboration (shared workspaces) is not part of this release.</p>

      <Card>
        <CardHeader title="Payment history" />
        {!data.payments.length ? <p className="py-8 text-center text-sm muted">No payments yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr className="border-b border-zinc-200 dark:border-white/[0.06]"><th className="table-head">Date</th><th className="table-head">Plan</th><th className="table-head text-right">Amount</th><th className="table-head">Status</th><th className="table-head">Payment ID</th></tr></thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
                {data.payments.map((p) => <tr key={p.id}><td className="table-cell">{fmtDateTime(p.createdAt)}</td><td className="table-cell">{p.plan}</td><td className="table-cell text-right tabular-nums">{p.currency} {(p.amount / 100).toFixed(2)}</td><td className="table-cell"><Badge tone={p.status === 'PAID' ? 'green' : p.status === 'FAILED' ? 'red' : 'gray'}>{p.status.toLowerCase()}</Badge></td><td className="table-cell mono text-xs">{p.razorpayPaymentId ?? '—'}</td></tr>)}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
