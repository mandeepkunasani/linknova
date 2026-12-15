import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend, Line, LineChart } from 'recharts';
import type { BreakdownItem, SeriesPoint } from '../../lib/types';
import { fmt, fmtDate } from '../../lib/format';
import { useTheme } from '../../store/theme';
import { cn } from '../ui';

export const PALETTE = ['#6366f1', '#22d3ee', '#f472b6', '#f59e0b', '#10b981', '#a78bfa', '#fb7185', '#38bdf8', '#84cc16', '#94a3b8'];

function useChartTheme() {
  const dark = useTheme((s) => s.theme) === 'dark';
  return { grid: dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)', axis: dark ? '#71717a' : '#a1a1aa', tooltipBg: dark ? '#13131c' : '#ffffff', tooltipBorder: dark ? 'rgba(255,255,255,0.1)' : '#e4e4e7', text: dark ? '#e4e4e7' : '#18181b' };
}

function ChartTooltip({ active, payload, label, labelFormatter }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; labelFormatter?: (l: string) => string }) {
  const t = useChartTheme();
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border px-3 py-2 text-xs shadow-lg" style={{ background: t.tooltipBg, borderColor: t.tooltipBorder, color: t.text }}>
      <div className="mb-1 font-medium">{labelFormatter ? labelFormatter(String(label)) : label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          <span className="opacity-70">{p.name}</span>
          <span className="ml-auto pl-3 font-semibold tabular-nums">{fmt(p.value)}</span>
        </div>
      ))}
    </div>
  );
}

const labelFor = (interval: string) => (d: string) => (interval === 'month' ? fmtDate(d, { month: 'short', year: 'numeric' }) : interval === 'week' ? `Week of ${fmtDate(d, { month: 'short', day: 'numeric' })}` : fmtDate(d, { weekday: 'short', month: 'short', day: 'numeric' }));

export function ClicksChart({ data, interval = 'day', height = 280, showUniques = true }: { data: SeriesPoint[]; interval?: string; height?: number; showUniques?: boolean }) {
  const t = useChartTheme();
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
        <defs>
          <linearGradient id="gClicks" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6366f1" stopOpacity={0.35} /><stop offset="100%" stopColor="#6366f1" stopOpacity={0} /></linearGradient>
          <linearGradient id="gUniq" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#22d3ee" stopOpacity={0.2} /><stop offset="100%" stopColor="#22d3ee" stopOpacity={0} /></linearGradient>
        </defs>
        <CartesianGrid stroke={t.grid} vertical={false} />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fill: t.axis, fontSize: 11 }} tickFormatter={(d: string) => fmtDate(d, interval === 'month' ? { month: 'short' } : { month: 'short', day: 'numeric' })} minTickGap={24} />
        <YAxis tickLine={false} axisLine={false} tick={{ fill: t.axis, fontSize: 11 }} allowDecimals={false} width={44} />
        <Tooltip content={<ChartTooltip labelFormatter={labelFor(interval)} />} cursor={{ stroke: t.grid, strokeWidth: 1 }} />
        <Area type="monotone" dataKey="clicks" name="Clicks" stroke="#6366f1" strokeWidth={2} fill="url(#gClicks)" animationDuration={600} />
        {showUniques && <Area type="monotone" dataKey="uniqueVisitors" name="Est. unique visitors" stroke="#22d3ee" strokeWidth={1.5} strokeDasharray="4 3" fill="url(#gUniq)" animationDuration={600} />}
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function MultiLineChart({ series, height = 280 }: { series: { name: string; points: SeriesPoint[] }[]; height?: number }) {
  const t = useChartTheme();
  const dates = series[0]?.points.map((p) => p.date) ?? [];
  const data = dates.map((d, i) => ({ date: d, ...Object.fromEntries(series.map((s) => [s.name, s.points[i]?.clicks ?? 0])) }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid stroke={t.grid} vertical={false} />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fill: t.axis, fontSize: 11 }} tickFormatter={(d: string) => fmtDate(d, { month: 'short', day: 'numeric' })} minTickGap={24} />
        <YAxis tickLine={false} axisLine={false} tick={{ fill: t.axis, fontSize: 11 }} allowDecimals={false} width={44} />
        <Tooltip content={<ChartTooltip labelFormatter={labelFor('day')} />} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {series.map((s, i) => <Line key={s.name} type="monotone" dataKey={s.name} stroke={PALETTE[i % PALETTE.length]} strokeWidth={2} dot={false} />)}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function HourlyChart({ data, height = 200 }: { data: { hour: number; clicks: number }[]; height?: number }) {
  const t = useChartTheme();
  const max = Math.max(1, ...data.map((d) => d.clicks));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
        <CartesianGrid stroke={t.grid} vertical={false} />
        <XAxis dataKey="hour" tickLine={false} axisLine={false} tick={{ fill: t.axis, fontSize: 10 }} tickFormatter={(h: number) => (h % 3 === 0 ? `${String(h).padStart(2, '0')}h` : '')} interval={0} />
        <YAxis tickLine={false} axisLine={false} tick={{ fill: t.axis, fontSize: 10 }} allowDecimals={false} width={40} />
        <Tooltip content={<ChartTooltip labelFormatter={(h) => `${String(h).padStart(2, '0')}:00 – ${String(h).padStart(2, '0')}:59`} />} cursor={{ fill: t.grid }} />
        <Bar dataKey="clicks" name="Clicks" radius={[4, 4, 0, 0]} animationDuration={500}>
          {data.map((d) => <Cell key={d.hour} fill="#6366f1" fillOpacity={0.25 + 0.75 * (d.clicks / max)} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function Donut({ items, height = 200, labelFor }: { items: BreakdownItem[]; height?: number; labelFor?: (l: string) => string }) {
  const total = items.reduce((s, i) => s + i.clicks, 0);
  return (
    <div className="flex items-center gap-4">
      <div style={{ width: height * 0.8, height }} className="relative shrink-0">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={items} dataKey="clicks" nameKey="label" innerRadius="62%" outerRadius="92%" paddingAngle={2} stroke="none" animationDuration={600}>
              {items.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
            </Pie>
            <Tooltip content={<ChartTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div><div className="text-lg font-semibold tabular-nums">{fmt(total)}</div><div className="text-[10px] muted">clicks</div></div>
        </div>
      </div>
      <ul className="min-w-0 flex-1 space-y-1.5 text-sm">
        {items.slice(0, 6).map((it, i) => (
          <li key={it.label} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: PALETTE[i % PALETTE.length] }} />
            <span className="truncate">{labelFor ? labelFor(it.label) : it.label}</span>
            <span className="ml-auto tabular-nums muted">{it.share}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BarList({ items, labelFor, empty = 'No data in this range' }: { items: BreakdownItem[]; labelFor?: (l: string) => React.ReactNode; empty?: string }) {
  const max = Math.max(1, ...items.map((i) => i.clicks));
  if (!items.length) return <p className="py-8 text-center text-sm muted">{empty}</p>;
  return (
    <ul className="space-y-1">
      {items.map((it) => (
        <li key={it.label} className="relative flex items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-sm">
          <div className={cn('absolute inset-y-0 left-0 rounded-md bg-brand-500/10 transition-all duration-500 dark:bg-brand-400/10')} style={{ width: `${(it.clicks / max) * 100}%` }} />
          <span className="relative truncate">{labelFor ? labelFor(it.label) : it.label}</span>
          <span className="relative shrink-0 tabular-nums font-medium">{fmt(it.clicks)} <span className="ml-1 text-xs font-normal muted">{it.share}%</span></span>
        </li>
      ))}
    </ul>
  );
}

export function Sparkline({ data, height = 36 }: { data: number[]; height?: number }) {
  const d = data.map((v, i) => ({ i, v }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={d} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
        <Area type="monotone" dataKey="v" stroke="#6366f1" strokeWidth={1.5} fill="#6366f1" fillOpacity={0.12} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}
