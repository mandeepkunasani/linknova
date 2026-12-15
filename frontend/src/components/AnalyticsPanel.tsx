import { useMemo, useState } from 'react';
import { Download, Globe2, Info, MonitorSmartphone, MousePointerClick, QrCode, Users, TrendingUp, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router';
import { Card, CardHeader, ErrorState, Select, Skeleton, StatCard, Tabs, UpgradeNotice, Button, Input } from './ui';
import { BarList, ClicksChart, Donut, HourlyChart } from './charts';
import { useApi } from '../lib/useApi';
import { download, errorMessage } from '../lib/api';
import { countryName, daysAgo, flag, fmt, pct, ymd } from '../lib/format';
import type { BreakdownItem, SeriesPoint, Summary, TopLink } from '../lib/types';

interface Dashboard {
  summary: Summary;
  timeseries: SeriesPoint[];
  topLinks: TopLink[];
  advanced: null | ({ hourly: { hour: number; clicks: number }[] } & Record<'country' | 'region' | 'city' | 'device' | 'browser' | 'os' | 'referrer', BreakdownItem[]>);
  plan: { advancedAnalytics: boolean; retentionDays: number; csvExport: boolean };
}

const PRESETS = [
  { value: '7', label: '7D' },
  { value: '30', label: '30D' },
  { value: '90', label: '90D' },
  { value: '365', label: '12M' },
  { value: 'custom', label: 'Custom' },
] as const;
type Preset = (typeof PRESETS)[number]['value'];

const deviceLabel = (l: string) => ({ DESKTOP: 'Desktop', MOBILE: 'Mobile', TABLET: 'Tablet', OTHER: 'Other' } as Record<string, string>)[l] ?? l;

export function useRange(initial: Preset = '30') {
  const [preset, setPreset] = useState<Preset>(initial);
  const [custom, setCustom] = useState({ from: daysAgo(29), to: ymd(new Date()) });
  const range = preset === 'custom' ? custom : { from: daysAgo(Number(preset) - 1), to: ymd(new Date()) };
  const picker = (
    <div className="flex flex-wrap items-center gap-2">
      <Tabs value={preset} onChange={setPreset} items={PRESETS.map((p) => ({ value: p.value, label: p.label }))} />
      {preset === 'custom' && (
        <div className="flex items-center gap-1.5">
          <Input type="date" className="h-8 w-36 py-1 text-xs" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
          <span className="text-xs muted">→</span>
          <Input type="date" className="h-8 w-36 py-1 text-xs" value={custom.to} min={custom.from} max={ymd(new Date())} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
        </div>
      )}
    </div>
  );
  return { range, picker };
}

export function AnalyticsPanel({ scope = {}, showTopLinks = true }: { scope?: { linkId?: string; campaignId?: string; domainId?: string }; showTopLinks?: boolean }) {
  const { range, picker } = useRange();
  const [interval, setInterval] = useState<'day' | 'week' | 'month'>('day');
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const qs = useMemo(() => {
    const p = new URLSearchParams({ from: range.from, to: range.to, interval, tz });
    Object.entries(scope).forEach(([k, v]) => v && p.set(k, v));
    return p.toString();
  }, [range.from, range.to, interval, tz, scope]);
  const { data, loading, error, reload } = useApi<Dashboard>(`/analytics/dashboard?${qs}`);
  const [geoTab, setGeoTab] = useState<'country' | 'region' | 'city'>('country');
  const [techTab, setTechTab] = useState<'browser' | 'os'>('browser');
  const s = data?.summary;

  async function exportCsv() {
    try {
      await download(`/analytics/export.csv?${qs}`, 'analytics.csv');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  if (error && !data) return <Card><ErrorState message={error} onRetry={reload} /></Card>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {picker}
        <div className="flex items-center gap-2">
          <Select className="h-8 w-28 py-1 text-xs" value={interval} onChange={(e) => setInterval(e.target.value as 'day')} aria-label="Interval">
            <option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option>
          </Select>
          {data?.plan.csvExport ? <Button variant="outline" size="sm" icon={<Download className="h-3.5 w-3.5" />} onClick={exportCsv}>Export CSV</Button> : data && <UpgradeNotice feature="CSV export" compact />}
        </div>
      </div>
      {data && data.summary.range.days < (new Date(range.to).getTime() - new Date(range.from).getTime()) / 86_400_000 + 1 && (
        <p className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400"><Info className="h-3.5 w-3.5" /> Your plan includes {data.plan.retentionDays} days of history, so the range starts on {data.summary.range.from}.</p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard loading={loading && !s} label="Clicks" icon={<MousePointerClick className="h-4 w-4" />} value={fmt(s?.clicks)} delta={s?.growthPercent} hint="vs previous period" />
        <StatCard loading={loading && !s} label="Est. unique visitors" icon={<Users className="h-4 w-4" />} value={fmt(s?.uniqueVisitors)} hint={<span title={s?.uniqueVisitorsNote} className="inline-flex cursor-help items-center gap-1"><Info className="h-3 w-3" /> estimated</span>} />
        <StatCard loading={loading && !s} label="QR scans" icon={<QrCode className="h-4 w-4" />} value={fmt(s?.qrScans)} hint={`${fmt(s?.totalQrScans)} all-time`} />
        <StatCard loading={loading && !s} label="All-time clicks" icon={<TrendingUp className="h-4 w-4" />} value={fmt(s?.totalClicks)} hint={`${s?.avgClicksPerLink ?? 0} avg per link`} />
      </div>

      <Card>
        <CardHeader title="Traffic" description={s ? `${s.range.from} → ${s.range.to} · growth ${pct(s.growthPercent)}` : 'Loading…'} />
        <div className="p-4">{loading && !data ? <Skeleton className="h-[280px] w-full" /> : <ClicksChart data={data?.timeseries ?? []} interval={interval} />}</div>
      </Card>

      {data && !data.advanced && <UpgradeNotice feature="Geographic, device, browser, referrer and hourly analytics" />}

      {data?.advanced && (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title={<span className="flex items-center gap-2"><Globe2 className="h-4 w-4 muted" /> Locations</span>} action={<Tabs value={geoTab} onChange={setGeoTab} items={[{ value: 'country', label: 'Country' }, { value: 'region', label: 'Region' }, { value: 'city', label: 'City' }]} />} />
              <div className="p-3">
                <BarList items={data.advanced[geoTab]} labelFor={(l) => (geoTab === 'country' ? <span>{flag(l)} {countryName(l)}</span> : l)} />
                <p className="px-2.5 pt-2 text-[11px] muted">Location comes from your CDN/edge headers when available; "Unknown" means none were provided.</p>
              </div>
            </Card>
            <Card>
              <CardHeader title="Referrers" description="Where visitors came from" />
              <div className="p-3"><BarList items={data.advanced.referrer} /></div>
            </Card>
          </div>
          <div className="grid gap-5 lg:grid-cols-3">
            <Card>
              <CardHeader title={<span className="flex items-center gap-2"><MonitorSmartphone className="h-4 w-4 muted" /> Devices</span>} />
              <div className="p-4">{data.advanced.device.length ? <Donut items={data.advanced.device} labelFor={deviceLabel} /> : <p className="py-8 text-center text-sm muted">No data</p>}</div>
            </Card>
            <Card>
              <CardHeader title="Technology" action={<Tabs value={techTab} onChange={setTechTab} items={[{ value: 'browser', label: 'Browser' }, { value: 'os', label: 'OS' }]} />} />
              <div className="p-3"><BarList items={data.advanced[techTab]} /></div>
            </Card>
            <Card>
              <CardHeader title={<span className="flex items-center gap-2"><Clock className="h-4 w-4 muted" /> Hourly traffic</span>} description={`Your time zone (${tz})`} />
              <div className="p-3"><HourlyChart data={data.advanced.hourly} /></div>
            </Card>
          </div>
        </>
      )}

      {showTopLinks && data && (
        <Card>
          <CardHeader title="Top links" description="Most clicked in this range" />
          {data.topLinks.length ? (
            <div className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
              {data.topLinks.map((l, i) => (
                <Link key={l.id} to={`/app/links/${l.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-zinc-50 dark:hover:bg-white/[0.02]">
                  <span className="w-5 text-xs muted tabular-nums">{i + 1}</span>
                  <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{l.title ?? `/${l.code}`}</div><div className="truncate text-xs muted">{l.domain ?? 'default'}/{l.code} → {l.destinationUrl}</div></div>
                  <div className="text-right"><div className="text-sm font-semibold tabular-nums">{fmt(l.clicks)}</div><div className="text-[11px] muted">{fmt(l.uniqueVisitors)} est. uniques</div></div>
                </Link>
              ))}
            </div>
          ) : <p className="py-10 text-center text-sm muted">No clicks in this range yet.</p>}
        </Card>
      )}
      <p className="flex items-start gap-1.5 text-[11px] muted"><Info className="mt-0.5 h-3 w-3 shrink-0" /> Clicks count every human visit; known bots and link-preview crawlers are excluded. Unique visitors are an estimate from a salted hash that rotates daily — no cookies or fingerprinting. <Link to="/privacy" className="underline">How we collect data</Link></p>
    </div>
  );
}
