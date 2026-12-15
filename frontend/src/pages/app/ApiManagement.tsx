import { useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, BookOpen, KeyRound, Plus, Activity } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge, Button, Card, CardHeader, ConfirmDialog, CopyButton, EmptyState, Field, Input, Modal, PageHeader, Skeleton, Tabs, UpgradeNotice, cn } from '../../components/ui';
import { API_URL, api, errorMessage } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { fmt, fmtDate, timeAgo } from '../../lib/format';
import { useAuth } from '../../store/auth';

interface Key { id: string; name: string; prefix: string; scopes: string[]; requestCount: number; lastUsedAt: string | null; revokedAt: string | null; createdAt: string }

const ENDPOINTS = [
  { m: 'GET', p: '/v1/links', s: 'links:read', d: 'List links. Query: search, status, tag, folderId, page, pageSize (≤100).' },
  { m: 'POST', p: '/v1/links', s: 'links:write', d: 'Create a link. Body: url, alias?, title?, description?, tags?, campaignName?, folderId?, domainId?, expiresAt?, activatesAt?, password?, redirectType? (301|302).' },
  { m: 'POST', p: '/v1/links/bulk', s: 'links:write', d: 'Create up to 500 links: { links: [...] }. Returns per-row results (HTTP 207).' },
  { m: 'GET', p: '/v1/links/:id', s: 'links:read', d: 'Retrieve one link.' },
  { m: 'PATCH', p: '/v1/links/:id', s: 'links:write', d: 'Update destination, title, tags, isActive, expiresAt, password (null removes) …' },
  { m: 'DELETE', p: '/v1/links/:id', s: 'links:write', d: 'Delete a link (204).' },
  { m: 'GET', p: '/v1/links/:id/analytics', s: 'analytics:read', d: 'Summary, time series, countries, devices, referrers. Query: from, to (YYYY-MM-DD), interval.' },
  { m: 'GET', p: '/v1/analytics/summary', s: 'analytics:read', d: 'Account-wide summary for a date range.' },
];
const mTone = { GET: 'blue', POST: 'green', PATCH: 'amber', DELETE: 'red' } as const;

function Docs({ rate }: { rate: number }) {
  const base = `${API_URL}/api`;
  return (
    <div className="space-y-5">
      <Card className="p-5 text-sm">
        <h3 className="font-semibold">Authentication</h3>
        <p className="mt-1 muted">Send your key as <code className="mono">Authorization: Bearer lnk_live_…</code> or <code className="mono">X-API-Key</code>. Keys are scoped; requests outside a key's scopes return <code className="mono">403</code>. Rate limit: <strong>{rate || '—'}</strong> requests/minute per key (<code className="mono">429</code> with <code className="mono">Retry-After</code> when exceeded). Base URL: <code className="mono">{base}</code></p>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-zinc-950 p-4 text-xs leading-relaxed text-zinc-300">{`curl -X POST ${base}/v1/links \\
  -H "Authorization: Bearer $LINKNOVA_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"url":"https://example.com/products/smartphones","alias":"phones","tags":["launch"]}'`}</pre>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-zinc-950 p-4 text-xs leading-relaxed text-zinc-300">{`// Node.js
const res = await fetch('${base}/v1/links/LINK_ID/analytics?from=2026-11-01&to=2026-11-30', {
  headers: { Authorization: \`Bearer \${process.env.LINKNOVA_API_KEY}\` },
});
const { data } = await res.json(); // { summary, timeseries, countries, devices, referrers }`}</pre>
        <p className="mt-3 text-xs muted">Errors use <code className="mono">{'{ "error": { "code", "message", "details" } }'}</code>. Plan limits return <code className="mono">402 PLAN_LIMIT</code>; invalid input <code className="mono">400</code>; unsafe destinations <code className="mono">422 UNSAFE_URL</code>; taken aliases <code className="mono">409</code>.</p>
      </Card>
      <Card>
        <CardHeader title="Endpoints" />
        <div className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
          {ENDPOINTS.map((e) => (
            <div key={e.m + e.p} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-start sm:gap-4">
              <div className="flex shrink-0 items-center gap-2 sm:w-72"><Badge tone={mTone[e.m as keyof typeof mTone]} className="w-14 justify-center">{e.m}</Badge><code className="mono">{e.p}</code></div>
              <div className="flex-1 text-sm muted">{e.d}</div>
              <Badge>{e.s}</Badge>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export default function ApiManagement() {
  const limits = useAuth((s) => s.limits);
  const [tab, setTab] = useState<'keys' | 'usage' | 'docs'>('keys');
  const keys = useApi<{ items: Key[]; scopes: string[]; apiAccess: boolean; rateLimitPerMinute: number }>('/api-keys');
  const usage = useApi<{ points: { date: string; requests: number; errors: number }[]; recent: { id: string; method: string; path: string; status: number; durationMs: number; createdAt: string; key: { name: string; prefix: string } }[] }>(tab === 'usage' ? '/api-keys/usage' : null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['links:read']);
  const [secret, setSecret] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<Key | null>(null);
  const [saving, setSaving] = useState(false);

  async function create() {
    setSaving(true);
    try {
      const { data } = await api.post('/api-keys', { name, scopes });
      setSecret(data.secret);
      setCreating(false);
      setName('');
      keys.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader title="API management" description="Programmatic link creation, retrieval and analytics." actions={<Tabs value={tab} onChange={setTab} items={[{ value: 'keys', label: 'Keys' }, { value: 'usage', label: 'Usage' }, { value: 'docs', label: 'Documentation' }]} />} />
      {!limits?.apiAccess && tab !== 'docs' && <div className="mb-5"><UpgradeNotice feature="API access" plan="Business" /></div>}
      {tab === 'keys' && limits?.apiAccess && (
        <Card>
          <CardHeader title="API keys" description="The full secret is shown only once. We store a SHA-256 hash." action={<Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCreating(true)}>Generate key</Button>} />
          {keys.loading && !keys.data ? <Skeleton className="m-4 h-24" /> : !keys.data?.items.length ? <EmptyState icon={<KeyRound className="h-5 w-5" />} title="No API keys" description="Generate a key to call the LinkNova API from your own systems." /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px]">
                <thead><tr className="border-b border-zinc-200 dark:border-white/[0.06]"><th className="table-head">Name</th><th className="table-head">Key</th><th className="table-head">Scopes</th><th className="table-head text-right">Requests</th><th className="table-head">Last used</th><th /></tr></thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
                  {keys.data.items.map((k) => (
                    <tr key={k.id} className={cn(k.revokedAt && 'opacity-50')}>
                      <td className="table-cell font-medium">{k.name}{k.revokedAt && <Badge tone="red" className="ml-2">revoked</Badge>}</td>
                      <td className="table-cell mono">{k.prefix}…</td>
                      <td className="table-cell"><div className="flex flex-wrap gap-1">{k.scopes.map((s) => <Badge key={s}>{s}</Badge>)}</div></td>
                      <td className="table-cell text-right tabular-nums">{fmt(k.requestCount)}</td>
                      <td className="table-cell text-xs muted">{k.lastUsedAt ? timeAgo(k.lastUsedAt) : 'never'}</td>
                      <td className="pr-4 text-right">{!k.revokedAt && <Button size="sm" variant="ghost" className="text-red-500" onClick={() => setRevoking(k)}>Revoke</Button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
      {tab === 'usage' && limits?.apiAccess && (
        <div className="space-y-5">
          <Card>
            <CardHeader title={<span className="flex items-center gap-2"><Activity className="h-4 w-4 muted" /> Requests, last 14 days</span>} description={`Rate limit ${keys.data?.rateLimitPerMinute ?? '—'} req/min per key`} />
            <div className="p-4">{!usage.data ? <Skeleton className="h-56" /> : (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={usage.data.points} margin={{ left: -16, right: 8, top: 8 }}>
                  <CartesianGrid vertical={false} stroke="rgba(120,120,140,0.15)" />
                  <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#71717a' }} tickFormatter={(d: string) => fmtDate(d, { month: 'short', day: 'numeric' })} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#71717a' }} allowDecimals={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                  <Bar dataKey="requests" name="Requests" stackId="a" fill="#6366f1" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="errors" name="Errors (4xx/5xx)" stackId="b" fill="#f43f5e" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}</div>
          </Card>
          <Card>
            <CardHeader title="Request history" description="Most recent 50 requests" />
            {!usage.data?.recent.length ? <p className="py-10 text-center text-sm muted">No API requests yet.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead><tr className="border-b border-zinc-200 dark:border-white/[0.06]"><th className="table-head">Time</th><th className="table-head">Request</th><th className="table-head">Status</th><th className="table-head text-right">Duration</th><th className="table-head">Key</th></tr></thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
                    {usage.data.recent.map((r) => (
                      <tr key={r.id}><td className="table-cell text-xs whitespace-nowrap muted">{timeAgo(r.createdAt)}</td><td className="table-cell"><Badge tone={mTone[r.method as keyof typeof mTone] ?? 'gray'}>{r.method}</Badge> <span className="mono">{r.path.replace('/api', '')}</span></td><td className="table-cell"><Badge tone={r.status < 400 ? 'green' : r.status < 500 ? 'amber' : 'red'}>{r.status}</Badge></td><td className="table-cell text-right tabular-nums">{r.durationMs} ms</td><td className="table-cell text-xs muted">{r.key.name}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
      {tab === 'docs' && <Docs rate={keys.data?.rateLimitPerMinute ?? 0} />}
      {tab !== 'docs' && <p className="mt-4 flex items-center gap-1.5 text-xs muted"><BookOpen className="h-3.5 w-3.5" /> Full reference in the Documentation tab and in <code className="mono">docs/API.md</code>.</p>}

      <Modal open={creating} onClose={() => setCreating(false)} title="Generate API key" footer={<><Button variant="ghost" onClick={() => setCreating(false)}>Cancel</Button><Button loading={saving} disabled={!name.trim() || !scopes.length} onClick={create}>Generate</Button></>}>
        <div className="space-y-4">
          <Field label="Name"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Zapier integration" /></Field>
          <div><span className="label">Scopes</span><div className="space-y-2">{keys.data?.scopes.map((s) => (
            <label key={s} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={scopes.includes(s)} onChange={() => setScopes(scopes.includes(s) ? scopes.filter((x) => x !== s) : [...scopes, s])} /><code className="mono">{s}</code></label>
          ))}</div></div>
        </div>
      </Modal>
      <Modal open={Boolean(secret)} onClose={() => setSecret(null)} title="Copy your API key now" footer={<Button onClick={() => setSecret(null)}>I've saved it</Button>}>
        <p className="mb-3 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"><AlertTriangle className="h-4 w-4 shrink-0" /> This is the only time the full key is shown. Store it in a secrets manager — never in frontend code.</p>
        <div className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-white/10 dark:bg-white/[0.03]"><code className="flex-1 break-all mono">{secret}</code><CopyButton value={secret ?? ''} /></div>
      </Modal>
      <ConfirmDialog open={Boolean(revoking)} onClose={() => setRevoking(null)} danger title={`Revoke "${revoking?.name}"?`} description="Requests using this key will fail immediately." confirmLabel="Revoke key" onConfirm={async () => { await api.delete(`/api-keys/${revoking!.id}`); setRevoking(null); toast.success('Key revoked'); keys.reload(); }} />
    </>
  );
}
