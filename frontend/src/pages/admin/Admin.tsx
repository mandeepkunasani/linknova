import { useMemo, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { toast } from 'sonner';
import { Activity, ArrowLeft, Flag, Gauge, LayoutDashboard, Link2, MousePointerClick, ScrollText, Search, ShieldAlert, Users, CreditCard, Database, Server, Cpu } from 'lucide-react';
import { Logo } from '../../components/Logo';
import { TopbarActions } from '../../layouts/AppLayout';
import { Badge, Button, Card, CardHeader, ErrorState, Input, Modal, PageHeader, Pagination, Select, Skeleton, StatCard, Textarea, cn, STATUS_TONE } from '../../components/ui';
import { BarList, ClicksChart } from '../../components/charts';
import { useRange } from '../../components/AnalyticsPanel';
import { api, errorMessage } from '../../lib/api';
import { useApi, useDebounced } from '../../lib/useApi';
import { countryName, flag, fmt, fmtDate, fmtDateTime, timeAgo } from '../../lib/format';
import type { BreakdownItem, Link as LinkT, SeriesPoint, Summary } from '../../lib/types';

const NAV = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/users', label: 'Users', icon: Users },
  { to: '/admin/links', label: 'Link moderation', icon: ShieldAlert },
  { to: '/admin/reports', label: 'Abuse reports', icon: Flag },
  { to: '/admin/subscriptions', label: 'Subscriptions', icon: CreditCard },
  { to: '/admin/health', label: 'System health', icon: Activity },
  { to: '/admin/audit', label: 'Audit log', icon: ScrollText },
];

export function AdminLayout() {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-zinc-200 bg-zinc-50/80 backdrop-blur-md dark:border-white/[0.06] dark:bg-ink-950/70">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3"><Link to="/admin"><Logo /></Link><Badge tone="red">Admin</Badge></div>
          <div className="flex items-center gap-2"><Link to="/app" className="hidden items-center gap-1 text-sm muted hover:text-zinc-900 sm:flex dark:hover:text-white"><ArrowLeft className="h-4 w-4" /> Back to app</Link><TopbarActions /></div>
        </div>
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 sm:px-6">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cn('flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition', isActive ? 'border-brand-500 text-zinc-900 dark:text-white' : 'border-transparent muted hover:text-zinc-800 dark:hover:text-zinc-200')}>
              <Icon className="h-4 w-4" />{label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8"><Outlet /></main>
    </div>
  );
}

export function AdminOverview() {
  const stats = useApi<{ totalUsers: number; activeUsers30d: number; totalLinks: number; totalRedirects: number; suspiciousLinks: number; reportedLinks: number; openReports: number; plans: Record<string, number> }>('/admin/stats');
  const { range, picker } = useRange();
  const an = useApi<{ summary: Summary; timeseries: SeriesPoint[]; countries: BreakdownItem[]; devices: BreakdownItem[]; referrers: BreakdownItem[]; signups: { date: string; count: number }[] }>(`/admin/analytics?from=${range.from}&to=${range.to}`);
  const s = stats.data;
  return (
    <>
      <PageHeader title="Platform overview" description="Live numbers from the production database." actions={picker} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard loading={!s} label="Total users" icon={<Users className="h-4 w-4" />} value={fmt(s?.totalUsers)} hint={`${fmt(s?.activeUsers30d)} active in 30 days`} />
        <StatCard loading={!s} label="Short links" icon={<Link2 className="h-4 w-4" />} value={fmt(s?.totalLinks)} />
        <StatCard loading={!s} label="Total redirects" icon={<MousePointerClick className="h-4 w-4" />} value={fmt(s?.totalRedirects)} hint="human clicks, all-time" />
        <StatCard loading={!s} label="Needs attention" icon={<ShieldAlert className="h-4 w-4" />} value={<span className="text-amber-500">{fmt((s?.suspiciousLinks ?? 0) + (s?.openReports ?? 0))}</span>} hint={`${fmt(s?.suspiciousLinks)} suspicious · ${fmt(s?.openReports)} open reports · ${fmt(s?.reportedLinks)} reported links`} />
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2"><CardHeader title="Platform clicks" description={an.data ? `${fmt(an.data.summary.clicks)} clicks · ${fmt(an.data.summary.uniqueVisitors)} est. uniques` : ' '} /><div className="p-4">{an.data ? <ClicksChart data={an.data.timeseries} /> : <Skeleton className="h-[280px]" />}</div></Card>
        <Card><CardHeader title="Plans" /><div className="space-y-3 p-5">{['FREE', 'PRO', 'BUSINESS'].map((p) => <div key={p} className="flex items-center justify-between text-sm"><Badge tone={p === 'FREE' ? 'gray' : p === 'PRO' ? 'brand' : 'blue'}>{p}</Badge><span className="font-semibold tabular-nums">{fmt(s?.plans[p] ?? 0)}</span></div>)}
          <div className="border-t border-zinc-200 pt-3 dark:border-white/[0.06]"><div className="text-xs muted">New signups in range</div><div className="text-xl font-semibold">{fmt(an.data?.signups.reduce((a, b) => a + b.count, 0))}</div></div></div></Card>
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card><CardHeader title="Countries" /><div className="p-3">{an.data ? <BarList items={an.data.countries} labelFor={(l) => `${flag(l)} ${countryName(l)}`} /> : <Skeleton className="h-40" />}</div></Card>
        <Card><CardHeader title="Devices" /><div className="p-3">{an.data ? <BarList items={an.data.devices} /> : <Skeleton className="h-40" />}</div></Card>
        <Card><CardHeader title="Referrers" /><div className="p-3">{an.data ? <BarList items={an.data.referrers} /> : <Skeleton className="h-40" />}</div></Card>
      </div>
    </>
  );
}

interface AdminUser { id: string; email: string; name: string; role: 'USER' | 'ADMIN'; status: 'ACTIVE' | 'SUSPENDED'; emailVerified: boolean; createdAt: string; lastLoginAt: string | null; subscription: { plan: string; currentPeriodEnd: string | null } | null; _count: { links: number } }

export function AdminUsers() {
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const [planF, setPlanF] = useState('');
  const { data, loading, error, reload } = useApi<{ items: AdminUser[]; total: number; pageSize: number }>(`/admin/users?page=${page}&search=${encodeURIComponent(q)}${planF ? `&plan=${planF}` : ''}`);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [plan, setPlan] = useState('FREE');
  const [days, setDays] = useState(30);
  async function update(id: string, body: Record<string, unknown>) {
    try {
      await api.patch(`/admin/users/${id}`, body);
      toast.success('User updated');
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }
  return (
    <>
      <PageHeader title="Users" description={data ? `${fmt(data.total)} users` : ''} />
      <Card>
        <div className="flex flex-col gap-2 border-b border-zinc-200 p-3 sm:flex-row dark:border-white/[0.06]">
          <div className="relative flex-1"><Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 muted" /><Input className="pl-9" placeholder="Search name or email" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
          <Select className="sm:w-40" value={planF} onChange={(e) => { setPlanF(e.target.value); setPage(1); }}><option value="">All plans</option><option>FREE</option><option>PRO</option><option>BUSINESS</option></Select>
        </div>
        {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? <Skeleton className="m-4 h-40" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead><tr className="border-b border-zinc-200 dark:border-white/[0.06]"><th className="table-head">User</th><th className="table-head">Plan</th><th className="table-head">Role</th><th className="table-head">Status</th><th className="table-head text-right">Links</th><th className="table-head">Last login</th><th /></tr></thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
                {data?.items.map((u) => (
                  <tr key={u.id}>
                    <td className="table-cell"><div className="font-medium">{u.name}</div><div className="text-xs muted">{u.email}{!u.emailVerified && ' · unverified'}</div></td>
                    <td className="table-cell"><Badge tone={u.subscription?.plan === 'FREE' ? 'gray' : 'brand'}>{u.subscription?.plan ?? 'FREE'}</Badge></td>
                    <td className="table-cell">{u.role === 'ADMIN' ? <Badge tone="red">admin</Badge> : <span className="text-xs muted">user</span>}</td>
                    <td className="table-cell"><Badge tone={u.status === 'ACTIVE' ? 'green' : 'red'} dot>{u.status.toLowerCase()}</Badge></td>
                    <td className="table-cell text-right tabular-nums">{fmt(u._count.links)}</td>
                    <td className="table-cell text-xs muted">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : 'never'}</td>
                    <td className="pr-3 text-right whitespace-nowrap">
                      <Button size="sm" variant="ghost" onClick={() => { setEditing(u); setPlan(u.subscription?.plan ?? 'FREE'); }}>Plan</Button>
                      <Button size="sm" variant="ghost" className={u.status === 'ACTIVE' ? 'text-red-500' : ''} onClick={() => update(u.id, { status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' })}>{u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}</Button>
                      <Button size="sm" variant="ghost" onClick={() => update(u.id, { role: u.role === 'ADMIN' ? 'USER' : 'ADMIN' })}>{u.role === 'ADMIN' ? 'Demote' : 'Make admin'}</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > data.pageSize && <Pagination page={page} totalPages={Math.ceil(data.total / data.pageSize)} total={data.total} onChange={setPage} />}
      </Card>
      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={`Change plan · ${editing?.email}`} width="max-w-sm" footer={<><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button onClick={async () => { await update(editing!.id, { plan, periodDays: days }); setEditing(null); }}>Apply</Button></>}>
        <div className="space-y-3"><Select value={plan} onChange={(e) => setPlan(e.target.value)}><option>FREE</option><option>PRO</option><option>BUSINESS</option></Select>
          {plan !== 'FREE' && <label className="block text-sm">Period (days)<Input type="number" min={1} max={3650} value={days} onChange={(e) => setDays(Number(e.target.value))} className="mt-1" /></label>}
          <p className="text-xs muted">Manual grants are recorded in the audit log.</p></div>
      </Modal>
    </>
  );
}

export function AdminLinks() {
  const [filter, setFilter] = useState('flagged');
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [page, setPage] = useState(1);
  const { data, loading, reload } = useApi<{ items: (LinkT & { owner: { email: string }; reportCount: number })[]; total: number; pageSize: number }>(`/admin/links?filter=${filter}&page=${page}&search=${encodeURIComponent(q)}`);
  async function moderate(id: string, action: 'block' | 'unblock' | 'approve') {
    try {
      await api.post(`/admin/links/${id}/moderate`, { action });
      toast.success(`Link ${action === 'block' ? 'blocked' : action === 'approve' ? 'approved' : 'unblocked'}`);
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }
  return (
    <>
      <PageHeader title="Link moderation" description="Review flagged, risky and reported links." />
      <Card>
        <div className="flex flex-col gap-2 border-b border-zinc-200 p-3 sm:flex-row dark:border-white/[0.06]">
          <div className="relative flex-1"><Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 muted" /><Input className="pl-9" placeholder="Search code, URL or owner email" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
          <Select className="sm:w-44" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }}><option value="flagged">Flagged</option><option value="reported">Reported</option><option value="risky">Risky</option><option value="blocked">Blocked</option><option value="all">All links</option></Select>
        </div>
        {loading && !data ? <Skeleton className="m-4 h-40" /> : !data?.items.length ? <p className="py-12 text-center text-sm muted">Nothing to review here. 🎉</p> : (
          <div className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
            {data.items.map((l) => (
              <div key={l.id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><a href={l.shortUrl} target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline dark:text-brand-300">/{l.code}</a><Badge tone={STATUS_TONE[l.status]} dot>{l.status}</Badge><Badge tone={l.riskLevel === 'SAFE' ? 'gray' : l.riskLevel === 'LOW' ? 'blue' : 'amber'}>risk: {l.riskLevel.toLowerCase()}</Badge>{l.reportCount > 0 && <Badge tone="red">{l.reportCount} report(s)</Badge>}</div>
                  <div className="mt-1 truncate text-xs mono muted">{l.destinationUrl}</div>
                  <div className="mt-0.5 text-xs muted">Owner {l.owner.email} · created {fmtDate(l.createdAt)} · {fmt(l.clickCount)} clicks</div>
                  {l.riskReasons.length > 0 && <ul className="mt-1 list-disc pl-4 text-xs text-amber-600 dark:text-amber-400">{l.riskReasons.map((r) => <li key={r}>{r}</li>)}</ul>}
                </div>
                <div className="flex shrink-0 gap-2">
                  {l.moderationStatus === 'FLAGGED' && <Button size="sm" variant="outline" onClick={() => moderate(l.id, 'approve')}>Approve</Button>}
                  {l.moderationStatus === 'BLOCKED' ? <Button size="sm" variant="outline" onClick={() => moderate(l.id, 'unblock')}>Unblock</Button> : <Button size="sm" variant="danger" onClick={() => moderate(l.id, 'block')}>Block</Button>}
                </div>
              </div>
            ))}
          </div>
        )}
        {data && data.total > data.pageSize && <Pagination page={page} totalPages={Math.ceil(data.total / data.pageSize)} total={data.total} onChange={setPage} />}
      </Card>
    </>
  );
}

interface Report { id: string; reportedUrl: string; reason: string; details: string | null; reporterEmail: string | null; status: string; resolutionNote: string | null; createdAt: string; resolvedAt: string | null; link: { id: string; code: string; destinationUrl: string; moderationStatus: string; user: { email: string } } | null; resolvedBy: { email: string } | null }

export function AdminReports() {
  const [status, setStatus] = useState('OPEN');
  const [page, setPage] = useState(1);
  const { data, loading, reload } = useApi<{ items: Report[]; total: number; pageSize: number }>(`/admin/reports?page=${page}${status ? `&status=${status}` : ''}`);
  const [acting, setActing] = useState<{ r: Report; status: 'RESOLVED' | 'DISMISSED' } | null>(null);
  const [note, setNote] = useState('');
  const [block, setBlock] = useState(true);
  return (
    <>
      <PageHeader title="Abuse reports" description="Reports submitted from the public report form and link interstitials." actions={<Select className="w-40" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="OPEN">Open</option><option value="RESOLVED">Resolved</option><option value="DISMISSED">Dismissed</option><option value="">All</option></Select>} />
      <Card>
        {loading && !data ? <Skeleton className="m-4 h-40" /> : !data?.items.length ? <p className="py-12 text-center text-sm muted">No reports.</p> : (
          <div className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
            {data.items.map((r) => (
              <div key={r.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center gap-2"><Badge tone="red">{r.reason}</Badge><span className="mono text-xs">{r.reportedUrl}</span><span className="text-xs muted">· {timeAgo(r.createdAt)}</span><Badge tone={r.status === 'OPEN' ? 'amber' : 'gray'} className="ml-auto">{r.status.toLowerCase()}</Badge></div>
                {r.details && <p className="mt-2 text-sm">{r.details}</p>}
                <div className="mt-1 text-xs muted">{r.link ? <>Matches /{r.link.code} → <span className="mono">{r.link.destinationUrl}</span> · owner {r.link.user.email} · {r.link.moderationStatus.toLowerCase()}</> : 'No matching link found'}{r.reporterEmail && <> · reporter {r.reporterEmail}</>}</div>
                {r.resolutionNote && <p className="mt-1 text-xs muted">Note: {r.resolutionNote} {r.resolvedBy && `— ${r.resolvedBy.email}, ${fmtDateTime(r.resolvedAt)}`}</p>}
                {r.status === 'OPEN' && <div className="mt-3 flex gap-2"><Button size="sm" variant="danger" onClick={() => { setActing({ r, status: 'RESOLVED' }); setBlock(Boolean(r.link)); setNote(''); }}>Resolve</Button><Button size="sm" variant="outline" onClick={() => { setActing({ r, status: 'DISMISSED' }); setBlock(false); setNote(''); }}>Dismiss</Button></div>}
              </div>
            ))}
          </div>
        )}
        {data && data.total > data.pageSize && <Pagination page={page} totalPages={Math.ceil(data.total / data.pageSize)} total={data.total} onChange={setPage} />}
      </Card>
      <Modal open={Boolean(acting)} onClose={() => setActing(null)} title={acting?.status === 'RESOLVED' ? 'Resolve report' : 'Dismiss report'} footer={<><Button variant="ghost" onClick={() => setActing(null)}>Cancel</Button><Button variant={acting?.status === 'RESOLVED' ? 'danger' : 'primary'} onClick={async () => { await api.patch(`/admin/reports/${acting!.r.id}`, { status: acting!.status, note: note || undefined, blockLink: block }); toast.success('Report updated'); setActing(null); reload(); }}>Confirm</Button></>}>
        <div className="space-y-3"><Textarea placeholder="Internal note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          {acting?.r.link && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={block} onChange={(e) => setBlock(e.target.checked)} /> Block the reported link</label>}</div>
      </Modal>
    </>
  );
}

export function AdminSubscriptions() {
  const [page, setPage] = useState(1);
  const { data, loading } = useApi<{ items: { id: string; plan: string; status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; updatedAt: string; user: { email: string; name: string } }[]; total: number; pageSize: number; revenuePaise: number; paidPayments: number }>(`/admin/subscriptions?page=${page}`);
  return (
    <>
      <PageHeader title="Subscriptions" description="Paid plans across the platform." />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard loading={!data} label="Paid subscriptions" value={fmt(data?.total)} />
        <StatCard loading={!data} label="Revenue collected" value={`₹${fmt((data?.revenuePaise ?? 0) / 100)}`} hint={`${fmt(data?.paidPayments)} payments`} />
      </div>
      <Card>
        {loading && !data ? <Skeleton className="m-4 h-40" /> : !data?.items.length ? <p className="py-12 text-center text-sm muted">No paid subscriptions yet.</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[600px] text-sm">
            <thead><tr className="border-b border-zinc-200 dark:border-white/[0.06]"><th className="table-head">Customer</th><th className="table-head">Plan</th><th className="table-head">Status</th><th className="table-head">Period ends</th><th className="table-head">Updated</th></tr></thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05]">{data.items.map((s) => <tr key={s.id}><td className="table-cell"><div className="font-medium">{s.user.name}</div><div className="text-xs muted">{s.user.email}</div></td><td className="table-cell"><Badge tone="brand">{s.plan}</Badge></td><td className="table-cell"><Badge tone={s.status === 'ACTIVE' ? 'green' : 'amber'}>{s.status.toLowerCase()}</Badge>{s.cancelAtPeriodEnd && <span className="ml-2 text-xs muted">not renewing</span>}</td><td className="table-cell">{fmtDate(s.currentPeriodEnd)}</td><td className="table-cell text-xs muted">{timeAgo(s.updatedAt)}</td></tr>)}</tbody>
          </table></div>
        )}
        {data && data.total > data.pageSize && <Pagination page={page} totalPages={Math.ceil(data.total / data.pageSize)} total={data.total} onChange={setPage} />}
      </Card>
    </>
  );
}

interface Health { status: string; database: { ok: boolean; latencyMs: number }; cache: { ok: boolean; kind: string; latencyMs: number }; clickQueue: { pending: number }; process: { uptimeSeconds: number; rssMb: number; heapUsedMb: number; node: string }; host: { loadAvg: number[]; cpus: number; freeMemMb: number }; integrations: Record<string, boolean> }

export function AdminHealth() {
  const { data, error, reload, loading } = useApi<Health>('/admin/health');
  const up = useMemo(() => { const s = data?.process.uptimeSeconds ?? 0; return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h ${Math.floor((s % 3600) / 60)}m`; }, [data]);
  if (error) return <Card><ErrorState message={error} onRetry={reload} /></Card>;
  const dot = (ok?: boolean) => <span className={cn('h-2.5 w-2.5 rounded-full', ok ? 'bg-emerald-500 shadow-[0_0_8px] shadow-emerald-500/60' : 'bg-red-500')} />;
  return (
    <>
      <PageHeader title="System health" description={data ? `Overall: ${data.status}` : ''} actions={<Button variant="outline" size="sm" loading={loading} onClick={reload}>Refresh</Button>} />
      {!data ? <Skeleton className="h-60" /> : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Card className="p-5"><div className="flex items-center gap-2 font-semibold"><Database className="h-4 w-4 muted" /> PostgreSQL {dot(data.database.ok)}</div><p className="mt-2 text-2xl font-semibold">{data.database.latencyMs} ms</p><p className="text-xs muted">query latency</p></Card>
          <Card className="p-5"><div className="flex items-center gap-2 font-semibold"><Gauge className="h-4 w-4 muted" /> Cache ({data.cache.kind}) {dot(data.cache.ok)}</div><p className="mt-2 text-2xl font-semibold">{data.cache.latencyMs} ms</p><p className="text-xs muted">{data.cache.kind === 'memory' ? 'In-memory fallback — set REDIS_URL in production' : 'ping latency'}</p></Card>
          <Card className="p-5"><div className="flex items-center gap-2 font-semibold"><Activity className="h-4 w-4 muted" /> Click queue</div><p className="mt-2 text-2xl font-semibold">{fmt(data.clickQueue.pending)}</p><p className="text-xs muted">events waiting for the analytics worker</p></Card>
          <Card className="p-5"><div className="flex items-center gap-2 font-semibold"><Server className="h-4 w-4 muted" /> API process</div><p className="mt-2 text-sm">Uptime <strong>{up}</strong></p><p className="text-sm">Memory <strong>{data.process.rssMb} MB</strong> RSS · heap {data.process.heapUsedMb} MB</p><p className="text-xs muted">Node {data.process.node}</p></Card>
          <Card className="p-5"><div className="flex items-center gap-2 font-semibold"><Cpu className="h-4 w-4 muted" /> Host</div><p className="mt-2 text-sm">Load {data.host.loadAvg.join(' / ')} on {data.host.cpus} CPU(s)</p><p className="text-sm">{fmt(data.host.freeMemMb)} MB free</p></Card>
          <Card className="p-5"><div className="font-semibold">Integrations</div><ul className="mt-2 space-y-1.5 text-sm">{Object.entries(data.integrations).map(([k, v]) => <li key={k} className="flex items-center justify-between"><span className="capitalize">{k.replace(/([A-Z])/g, ' $1')}</span><Badge tone={v ? 'green' : 'gray'}>{v ? 'configured' : 'not set'}</Badge></li>)}</ul></Card>
        </div>
      )}
    </>
  );
}

export function AdminAudit() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const { data, loading } = useApi<{ items: { id: string; action: string; entityType: string | null; entityId: string | null; metadata: unknown; createdAt: string; actor: { email: string } | null }[]; total: number; pageSize: number }>(`/admin/audit?page=${page}${action ? `&action=${action}` : ''}`);
  return (
    <>
      <PageHeader title="Audit log" description="Security-relevant and administrative actions." actions={<Select className="w-44" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}><option value="">All actions</option><option value="auth.">Auth</option><option value="admin.">Admin</option><option value="apikey.">API keys</option><option value="domain.">Domains</option><option value="billing.">Billing</option></Select>} />
      <Card>
        {loading && !data ? <Skeleton className="m-4 h-40" /> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b border-zinc-200 dark:border-white/[0.06]"><th className="table-head">When</th><th className="table-head">Action</th><th className="table-head">Actor</th><th className="table-head">Target</th></tr></thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05]">{data?.items.map((a) => <tr key={a.id}><td className="table-cell text-xs whitespace-nowrap muted">{fmtDateTime(a.createdAt)}</td><td className="table-cell"><code className="mono">{a.action}</code></td><td className="table-cell text-xs">{a.actor?.email ?? '—'}</td><td className="table-cell text-xs muted">{a.entityType ? `${a.entityType} ${a.entityId?.slice(0, 10)}…` : '—'}{a.metadata ? <span className="ml-1 mono">{JSON.stringify(a.metadata).slice(0, 80)}</span> : null}</td></tr>)}</tbody>
          </table></div>
        )}
        {data && data.total > data.pageSize && <Pagination page={page} totalPages={Math.ceil(data.total / data.pageSize)} total={data.total} onChange={setPage} />}
      </Card>
    </>
  );
}
