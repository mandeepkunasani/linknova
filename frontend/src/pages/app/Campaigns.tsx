import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { ArrowLeft, Download, GitCompare, Megaphone, Plus, Target, Trash2, Pencil, X } from 'lucide-react';
import { Badge, Button, Card, CardHeader, ConfirmDialog, CopyButton, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Skeleton, Textarea, Toggle, UpgradeNotice, STATUS_TONE, Select } from '../../components/ui';
import { AnalyticsPanel, useRange } from '../../components/AnalyticsPanel';
import { MultiLineChart } from '../../components/charts';
import { api, download, errorMessage } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { fmt, fmtDate, pct } from '../../lib/format';
import { useAuth } from '../../store/auth';
import { API_URL } from '../../lib/api';
import type { Campaign, Link as LinkT, Paged, SeriesPoint, Summary } from '../../lib/types';

function CampaignForm({ initial, onClose, onSaved }: { initial?: Campaign; onClose: () => void; onSaved: (c: Campaign) => void }) {
  const [f, setF] = useState({
    name: initial?.name ?? '', description: initial?.description ?? '', utmSource: initial?.utmSource ?? '', utmMedium: initial?.utmMedium ?? '', utmCampaign: initial?.utmCampaign ?? '',
    startDate: initial?.startDate?.slice(0, 10) ?? '', endDate: initial?.endDate?.slice(0, 10) ?? '', conversionTracking: initial?.conversionTracking ?? false,
  });
  const [saving, setSaving] = useState(false);
  async function save() {
    setSaving(true);
    const body = { ...f, description: f.description || null, utmSource: f.utmSource || null, utmMedium: f.utmMedium || null, utmCampaign: f.utmCampaign || null, startDate: f.startDate || null, endDate: f.endDate || null };
    try {
      const { data } = initial ? await api.patch(`/campaigns/${initial.id}`, body) : await api.post('/campaigns', body);
      toast.success(initial ? 'Campaign updated' : 'Campaign created');
      onSaved(data.campaign);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal open onClose={onClose} title={initial ? 'Edit campaign' : 'New campaign'} width="max-w-xl" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={saving} disabled={!f.name.trim()} onClick={save}>{initial ? 'Save' : 'Create campaign'}</Button></>}>
      <div className="space-y-4">
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Diwali Sale 2026" /></Field>
        <Field label="Description"><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="utm_source"><Input value={f.utmSource} onChange={(e) => setF({ ...f, utmSource: e.target.value })} placeholder="newsletter" /></Field>
          <Field label="utm_medium"><Input value={f.utmMedium} onChange={(e) => setF({ ...f, utmMedium: e.target.value })} placeholder="email" /></Field>
          <Field label="utm_campaign"><Input value={f.utmCampaign} onChange={(e) => setF({ ...f, utmCampaign: e.target.value })} placeholder="diwali" /></Field>
        </div>
        <p className="-mt-2 text-xs muted">UTM parameters are appended to destinations at redirect time (existing parameters are kept).</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start date"><Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
          <Field label="End date"><Input type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field>
        </div>
        <Toggle checked={f.conversionTracking} onChange={(v) => setF({ ...f, conversionTracking: v })} label="Conversion tracking" />
        {f.conversionTracking && <p className="text-xs muted">Redirects will append <code className="mono">lnk_cid</code> to the destination. Your site posts it back to record a conversion — see the snippet on the campaign page.</p>}
      </div>
    </Modal>
  );
}

function Compare({ campaigns }: { campaigns: Campaign[] }) {
  const [ids, setIds] = useState<string[]>(campaigns.slice(0, 2).map((c) => c.id));
  const { range, picker } = useRange();
  const { data, loading } = useApi<{ items: { id: string; name: string; summary: Summary; series: SeriesPoint[]; conversions: number; conversionRate: number }[] }>(ids.length ? `/campaigns/compare?ids=${ids.join(',')}&from=${range.from}&to=${range.to}` : null);
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2"><GitCompare className="h-4 w-4 muted" /> Compare campaigns</span>} description="Select up to 5" action={picker} />
      <div className="flex flex-wrap gap-2 border-b border-zinc-200 px-5 py-3 dark:border-white/[0.06]">
        {campaigns.map((c) => {
          const on = ids.includes(c.id);
          return <button key={c.id} onClick={() => setIds(on ? ids.filter((x) => x !== c.id) : [...ids, c.id].slice(0, 5))} className={`rounded-full border px-3 py-1 text-xs font-medium transition ${on ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200' : 'border-zinc-300 muted dark:border-white/10'}`}>{c.name}</button>;
        })}
      </div>
      <div className="p-4">
        {loading && !data ? <Skeleton className="h-72" /> : data?.items.length ? (
          <>
            <MultiLineChart series={data.items.map((i) => ({ name: i.name, points: i.series }))} />
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead><tr><th className="table-head">Campaign</th><th className="table-head text-right">Clicks</th><th className="table-head text-right">Est. uniques</th><th className="table-head text-right">Growth</th><th className="table-head text-right">Conversions</th><th className="table-head text-right">Conv. rate</th></tr></thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
                  {data.items.map((i) => <tr key={i.id}><td className="table-cell font-medium">{i.name}</td><td className="table-cell text-right tabular-nums">{fmt(i.summary.clicks)}</td><td className="table-cell text-right tabular-nums">{fmt(i.summary.uniqueVisitors)}</td><td className="table-cell text-right">{pct(i.summary.growthPercent)}</td><td className="table-cell text-right tabular-nums">{fmt(i.conversions)}</td><td className="table-cell text-right">{i.conversionRate}%</td></tr>)}
                </tbody>
              </table>
            </div>
          </>
        ) : <p className="py-10 text-center text-sm muted">Select campaigns to compare.</p>}
      </div>
    </Card>
  );
}

export default function Campaigns() {
  const limits = useAuth((s) => s.limits);
  const { data, loading, error, reload, planLimited } = useApi<{ items: Campaign[] }>(limits?.campaigns ? '/campaigns' : null);
  const [creating, setCreating] = useState(false);
  const nav = useNavigate();
  if (!limits?.campaigns || planLimited) return <><PageHeader title="Campaigns" description="Group links, apply UTM tags and compare performance." /><UpgradeNotice feature="Campaign management" /></>;
  return (
    <>
      <PageHeader title="Campaigns" description="Group links, apply UTM tags, compare performance and track conversions." actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>New campaign</Button>} />
      {error ? <Card><ErrorState message={error} onRetry={reload} /></Card> : loading && !data ? <div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-40" />)}</div> : !data?.items.length ? (
        <Card><EmptyState icon={<Megaphone className="h-5 w-5" />} title="No campaigns yet" description="Create a campaign, then add links to it — or type a campaign name when creating a link." action={<Button size="sm" onClick={() => setCreating(true)}>Create campaign</Button>} /></Card>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.items.map((c) => (
              <Link key={c.id} to={`/app/campaigns/${c.id}`}>
                <Card className="h-full p-5 transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-lg dark:hover:border-brand-500/30">
                  <div className="flex items-start justify-between gap-2"><h3 className="font-semibold">{c.name}</h3>{c.conversionTracking && <Badge tone="green"><Target className="h-3 w-3" /> Conversions</Badge>}</div>
                  {c.description && <p className="mt-1 line-clamp-2 text-sm muted">{c.description}</p>}
                  <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                    <div><div className="text-lg font-semibold tabular-nums">{fmt(c.clicks)}</div><div className="text-[11px] muted">clicks (30d)</div></div>
                    <div><div className="text-lg font-semibold tabular-nums">{fmt(c.linkCount)}</div><div className="text-[11px] muted">links</div></div>
                    <div><div className="text-lg font-semibold tabular-nums">{fmt(c.conversions)}</div><div className="text-[11px] muted">conversions</div></div>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs muted"><span>{c.startDate ? `${fmtDate(c.startDate)} – ${fmtDate(c.endDate)}` : `Created ${fmtDate(c.createdAt)}`}</span><span className={c.growthPercent && c.growthPercent < 0 ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}>{pct(c.growthPercent)}</span></div>
                </Card>
              </Link>
            ))}
          </div>
          {data.items.length > 1 && <Compare campaigns={data.items} />}
        </div>
      )}
      {creating && <CampaignForm onClose={() => setCreating(false)} onSaved={(c) => { setCreating(false); nav(`/app/campaigns/${c.id}`); }} />}
    </>
  );
}

export function CampaignDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data, loading, error, reload } = useApi<{ campaign: Campaign; links: LinkT[]; conversions: { name: string; count: number; value: number }[] }>(`/campaigns/${id}`);
  const all = useApi<Paged<LinkT>>('/links?pageSize=100');
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [adding, setAdding] = useState('');
  const [panelKey, setPanelKey] = useState(0);
  if (error) return <Card><ErrorState message={error} onRetry={reload} /></Card>;
  if (loading && !data) return <Skeleton className="h-96" />;
  if (!data) return null;
  const c = data.campaign;
  const available = all.data?.items.filter((l) => !data.links.some((x) => x.id === l.id)) ?? [];
  const snippet = `// On your destination page / checkout success page
const cid = new URLSearchParams(location.search).get('lnk_cid');
if (cid) fetch('${API_URL}/api/public/conversions', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ clickId: cid, event: 'purchase', value: 1499 })
});`;
  return (
    <>
      <Link to="/app/campaigns" className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-zinc-900 dark:hover:text-white"><ArrowLeft className="h-4 w-4" /> Campaigns</Link>
      <PageHeader title={c.name} description={c.description ?? undefined} actions={<>
        <Button variant="outline" size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={() => download(`/campaigns/${c.id}/export.csv`, 'campaign.csv').catch((e) => toast.error(errorMessage(e)))}>Export report</Button>
        <Button variant="outline" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditing(true)}>Edit</Button>
        <Button variant="ghost" size="sm" className="text-red-500" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setDeleting(true)}>Delete</Button>
      </>} />
      <div className="mb-5 flex flex-wrap gap-2 text-xs">
        {c.utmSource && <Badge>utm_source={c.utmSource}</Badge>}{c.utmMedium && <Badge>utm_medium={c.utmMedium}</Badge>}{c.utmCampaign && <Badge>utm_campaign={c.utmCampaign}</Badge>}
        {c.startDate && <Badge tone="blue">{fmtDate(c.startDate)} – {fmtDate(c.endDate)}</Badge>}
      </div>
      <AnalyticsPanel key={panelKey} scope={{ campaignId: c.id }} />
      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={`Links (${data.links.length})`} action={
            <div className="flex gap-2">
              <Select className="h-8 w-56 py-1 text-xs" value={adding} onChange={(e) => setAdding(e.target.value)}><option value="">Add an existing link…</option>{available.map((l) => <option key={l.id} value={l.id}>{l.title ?? `/${l.code}`}</option>)}</Select>
              <Button size="sm" disabled={!adding} onClick={async () => { await api.post(`/campaigns/${c.id}/links`, { linkIds: [adding] }); setAdding(''); reload(); setPanelKey((k) => k + 1); toast.success('Link added'); }}>Add</Button>
            </div>} />
          {data.links.length ? (
            <div className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
              {data.links.map((l) => (
                <div key={l.id} className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1"><Link to={`/app/links/${l.id}`} className="truncate text-sm font-medium text-brand-600 hover:underline dark:text-brand-300">{l.shortUrl.replace(/^https?:\/\//, '')}</Link><div className="truncate text-xs muted">{l.title ? `${l.title} · ` : ''}{l.destinationUrl}</div></div>
                  <CopyButton value={l.shortUrl} />
                  <Badge tone={STATUS_TONE[l.status]} dot>{l.status}</Badge>
                  <span className="w-16 text-right text-sm font-semibold tabular-nums">{fmt(l.clickCount)}</span>
                  <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Remove from campaign" onClick={async () => { await api.delete(`/campaigns/${c.id}/links/${l.id}`); reload(); setPanelKey((k) => k + 1); }}><X className="h-3.5 w-3.5" /></Button>
                </div>
              ))}
            </div>
          ) : <p className="py-10 text-center text-sm muted">No links in this campaign yet.</p>}
        </Card>
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><Target className="h-4 w-4 muted" /> Conversions</span>} description={c.conversionTracking ? 'Events reported by your site' : 'Not enabled'} />
          <div className="p-4">
            {c.conversionTracking ? (
              <>
                {data.conversions.length ? <ul className="mb-4 space-y-2">{data.conversions.map((x) => <li key={x.name} className="flex justify-between text-sm"><span>{x.name}</span><span className="font-semibold tabular-nums">{fmt(x.count)} <span className="text-xs font-normal muted">· value {fmt(x.value)}</span></span></li>)}</ul> : <p className="mb-4 text-sm muted">No conversions recorded yet.</p>}
                <pre className="overflow-x-auto rounded-lg bg-zinc-950 p-3 text-[11px] leading-relaxed text-zinc-300">{snippet}</pre>
              </>
            ) : <p className="text-sm muted">Enable conversion tracking in campaign settings to attribute purchases or sign-ups to clicks.</p>}
          </div>
        </Card>
      </div>
      {editing && <CampaignForm initial={c} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
      <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} danger title="Delete campaign?" description="Links and recorded conversion events are kept; only the campaign grouping, UTM settings and tracking are removed." confirmLabel="Delete campaign" onConfirm={async () => { await api.delete(`/campaigns/${c.id}`); toast.success('Campaign deleted'); nav('/app/campaigns'); }} />
    </>
  );
}
