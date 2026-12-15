import { Link } from 'react-router';
import { ArrowRight, Link2, MousePointerClick, PlusCircle, Users, CheckCircle2, Clock3, Gauge, QrCode, Megaphone, Globe } from 'lucide-react';
import { Button, Card, CardHeader, PageHeader, Skeleton, StatCard, Badge, STATUS_TONE, EmptyState, DomainIcon } from '../../components/ui';
import { ClicksChart, BarList } from '../../components/charts';
import { useApi } from '../../lib/useApi';
import { daysAgo, fmt, timeAgo, ymd } from '../../lib/format';
import { useAuth } from '../../store/auth';
import type { BreakdownItem, Link as LinkT, Paged, SeriesPoint, Summary, TopLink } from '../../lib/types';

export default function Overview() {
  const { user, limits, plan } = useAuth();
  const qs = `from=${daysAgo(29)}&to=${ymd(new Date())}`;
  const dash = useApi<{ summary: Summary; timeseries: SeriesPoint[]; topLinks: TopLink[]; advanced: null | { referrer: BreakdownItem[] } }>(`/analytics/dashboard?${qs}`);
  const recent = useApi<Paged<LinkT>>('/links?pageSize=6');
  const meta = useApi<{ usage: { linksThisMonth: number; linksPerMonth: number } }>('/links/meta');
  const s = dash.data?.summary;
  const usage = meta.data?.usage;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <PageHeader title={`${greeting}, ${user?.name.split(' ')[0] ?? ''}`} description="Here's how your links performed over the last 30 days." actions={<Link to="/app/create"><Button icon={<PlusCircle className="h-4 w-4" />}>Create short link</Button></Link>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <StatCard loading={!s} label="Total links" icon={<Link2 className="h-4 w-4" />} value={fmt(s?.totalLinks)} />
        <StatCard loading={!s} label="Total clicks" icon={<MousePointerClick className="h-4 w-4" />} value={fmt(s?.totalClicks)} hint="all-time" />
        <StatCard loading={!s} label="Est. unique visitors" icon={<Users className="h-4 w-4" />} value={fmt(s?.uniqueVisitors)} hint="30 days" />
        <StatCard loading={!s} label="Active links" icon={<CheckCircle2 className="h-4 w-4" />} value={fmt(s?.activeLinks)} />
        <StatCard loading={!s} label="Expired links" icon={<Clock3 className="h-4 w-4" />} value={fmt(s?.expiredLinks)} />
        <StatCard loading={!s} label="Avg clicks / link" icon={<Gauge className="h-4 w-4" />} value={s?.avgClicksPerLink ?? 0} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Clicks, last 30 days" description={s ? `${fmt(s.clicks)} clicks · ${s.growthPercent === null ? 'new' : `${s.growthPercent > 0 ? '+' : ''}${s.growthPercent}%`} vs previous 30 days` : ' '} action={<Link to="/app/analytics" className="text-xs font-medium text-brand-600 hover:underline dark:text-brand-300">Full analytics →</Link>} />
          <div className="p-4">{dash.loading && !dash.data ? <Skeleton className="h-[260px]" /> : <ClicksChart data={dash.data?.timeseries ?? []} height={260} />}</div>
        </Card>
        <div className="space-y-5">
          <Card className="p-5">
            <div className="flex items-center justify-between"><span className="text-sm font-semibold">Monthly usage</span><Badge tone="brand">{plan}</Badge></div>
            {usage ? (
              <>
                <div className="mt-3 flex items-baseline gap-1"><span className="text-2xl font-semibold tabular-nums">{fmt(usage.linksThisMonth)}</span><span className="text-sm muted">/ {fmt(usage.linksPerMonth)} links</span></div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.07]"><div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-cyan-400 transition-all duration-700" style={{ width: `${Math.min(100, (usage.linksThisMonth / usage.linksPerMonth) * 100)}%` }} /></div>
                {plan !== 'BUSINESS' && <Link to="/app/billing" className="mt-3 inline-block text-xs font-medium text-brand-600 hover:underline dark:text-brand-300">Need more? Upgrade →</Link>}
              </>
            ) : <Skeleton className="mt-3 h-12" />}
          </Card>
          <Card>
            <CardHeader title="Top referrers" />
            <div className="p-3">{dash.data?.advanced ? <BarList items={dash.data.advanced.referrer.slice(0, 5)} /> : dash.data ? <p className="px-2 py-4 text-sm muted">Referrer breakdowns are part of advanced analytics on <Link className="text-brand-600 underline dark:text-brand-300" to="/app/billing">Pro</Link>.</p> : <Skeleton className="h-32" />}</div>
          </Card>
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Recent links" action={<Link to="/app/links" className="flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300">View all <ArrowRight className="h-3 w-3" /></Link>} />
          {recent.loading && !recent.data ? <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}</div> : recent.data?.items.length ? (
            <div className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
              {recent.data.items.map((l) => (
                <Link key={l.id} to={`/app/links/${l.id}`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-zinc-50 dark:hover:bg-white/[0.02]">
                  <DomainIcon url={l.destinationUrl} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-brand-600 dark:text-brand-300">{l.shortUrl.replace(/^https?:\/\//, '')}</div>
                    <div className="truncate text-xs muted">{l.title ? `${l.title} · ` : ''}{l.destinationUrl}</div>
                  </div>
                  <Badge tone={STATUS_TONE[l.status]} dot>{l.status}</Badge>
                  <div className="w-20 text-right"><div className="text-sm font-semibold tabular-nums">{fmt(l.clickCount)}</div><div className="text-[11px] muted">{timeAgo(l.createdAt)}</div></div>
                </Link>
              ))}
            </div>
          ) : <EmptyState icon={<Link2 className="h-5 w-5" />} title="No links yet" description="Create your first short link to start tracking clicks." action={<Link to="/app/create"><Button size="sm">Create link</Button></Link>} />}
        </Card>
        <Card className="p-5">
          <h3 className="text-sm font-semibold">Quick actions</h3>
          <div className="mt-3 space-y-2">
            {[
              { to: '/app/qr', icon: QrCode, label: 'Design a QR code', sub: 'PNG & SVG with your colours' },
              { to: '/app/campaigns', icon: Megaphone, label: 'Start a campaign', sub: limits?.campaigns ? 'Group links & compare' : 'Available on Pro' },
              { to: '/app/domains', icon: Globe, label: 'Connect a domain', sub: limits?.customDomains ? 'Branded short links' : 'Available on Business' },
            ].map(({ to, icon: Icon, label, sub }) => (
              <Link key={to} to={to} className="flex items-center gap-3 rounded-lg border border-zinc-200 p-3 transition hover:border-brand-300 hover:bg-brand-50/40 dark:border-white/[0.07] dark:hover:border-brand-500/30 dark:hover:bg-brand-500/[0.04]">
                <div className="grid h-9 w-9 place-items-center rounded-lg bg-zinc-100 dark:bg-white/[0.05]"><Icon className="h-4 w-4 text-brand-600 dark:text-brand-300" /></div>
                <div><div className="text-sm font-medium">{label}</div><div className="text-xs muted">{sub}</div></div>
              </Link>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}
