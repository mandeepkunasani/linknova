import { useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, BarChart3, CheckCircle2, Clock, Globe, Plus, RefreshCw, Trash2, Info } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, CopyButton, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Skeleton, UpgradeNotice } from '../../components/ui';
import { AnalyticsPanel } from '../../components/AnalyticsPanel';
import { api, errorMessage } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { fmtDateTime, timeAgo } from '../../lib/format';
import { useAuth } from '../../store/auth';
import type { Domain } from '../../lib/types';

const tone = { VERIFIED: 'green', PENDING: 'amber', FAILED: 'red' } as const;

function Record({ type, name, value }: { type: string; name: string; value: string }) {
  return (
    <div className="grid grid-cols-[60px_1fr] gap-x-3 gap-y-1 rounded-lg bg-zinc-50 p-3 text-xs sm:grid-cols-[60px_1fr_1fr] dark:bg-white/[0.03]">
      <span className="font-semibold">{type}</span>
      <span className="flex min-w-0 items-center gap-1"><span className="truncate mono">{name}</span><CopyButton value={name} /></span>
      <span className="col-span-2 flex min-w-0 items-center gap-1 sm:col-span-1"><span className="truncate mono">{value}</span><CopyButton value={value} /></span>
    </div>
  );
}

export default function Domains() {
  const limits = useAuth((s) => s.limits);
  const { data, loading, error, reload } = useApi<{ items: Domain[]; limit: number; devDomainsAllowed: boolean }>('/domains');
  const [adding, setAdding] = useState(false);
  const [hostname, setHostname] = useState('');
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Domain | null>(null);
  const [analytics, setAnalytics] = useState<Domain | null>(null);

  if (limits && limits.customDomains < 1) return <><PageHeader title="Custom domains" description="Use your own branded domain for short links." /><UpgradeNotice feature="Custom domains" plan="Business" /></>;

  async function add() {
    setSaving(true);
    try {
      await api.post('/domains', { hostname });
      setAdding(false);
      setHostname('');
      toast.success('Domain added — now add the DNS records');
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }
  async function verify(d: Domain) {
    setVerifying(d.id);
    try {
      const { data: r } = await api.post(`/domains/${d.id}/verify`);
      if (r.verified) toast.success(`${d.hostname} verified`);
      else toast.error(r.error ?? 'Verification failed');
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setVerifying(null);
    }
  }

  return (
    <>
      <PageHeader title="Custom domains" description={data ? `${data.items.length} of ${data.limit} domains used` : 'Branded short links on your own domain.'} actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)} disabled={Boolean(data && data.items.length >= data.limit)}>Add domain</Button>} />
      <Card className="mb-5 flex gap-3 p-4 text-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
        <div className="muted">A custom domain works only when <strong className="text-zinc-800 dark:text-zinc-200">all three</strong> are in place: (1) the TXT record proving ownership, (2) a CNAME/ALIAS pointing the domain at LinkNova, and (3) the domain added to your hosting provider so it serves TLS. LinkNova verifies (1); it cannot configure your DNS or certificates for you.
          {data?.devDomainsAllowed && <> For local development, domains ending in <code className="mono">.localhost</code> or <code className="mono">.test</code> verify instantly — e.g. add <code className="mono">go.brand.localhost</code> and open <code className="mono">http://go.brand.localhost:4000/alias</code> in Chrome.</>}
        </div>
      </Card>
      {error ? <Card><ErrorState message={error} onRetry={reload} /></Card> : loading && !data ? <Skeleton className="h-48" /> : !data?.items.length ? (
        <Card><EmptyState icon={<Globe className="h-5 w-5" />} title="No custom domains" description="Connect a domain like go.yourbrand.com to create branded short links." action={<Button size="sm" onClick={() => setAdding(true)}>Add domain</Button>} /></Card>
      ) : (
        <div className="space-y-4">
          {data.items.map((d) => (
            <Card key={d.id} className="p-5 animate-slide-up">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 place-items-center rounded-lg bg-zinc-100 dark:bg-white/[0.05]"><Globe className="h-5 w-5 text-brand-500" /></div>
                  <div>
                    <div className="flex items-center gap-2"><span className="font-semibold">{d.hostname}</span><Badge tone={tone[d.status]} dot>{d.status.toLowerCase()}</Badge>{d.devDomain && <Badge>dev</Badge>}</div>
                    <div className="text-xs muted">{d.linkCount} link(s) · {d.verifiedAt ? `verified ${fmtDateTime(d.verifiedAt)}` : d.lastCheckedAt ? `last checked ${timeAgo(d.lastCheckedAt)}` : `added ${timeAgo(d.createdAt)}`}</div>
                  </div>
                </div>
                <div className="flex gap-2">
                  {d.status === 'VERIFIED' && <Button size="sm" variant="outline" icon={<BarChart3 className="h-3.5 w-3.5" />} onClick={() => setAnalytics(d)}>Analytics</Button>}
                  <Button size="sm" variant={d.status === 'VERIFIED' ? 'ghost' : 'primary'} loading={verifying === d.id} icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => verify(d)}>{d.status === 'VERIFIED' ? 'Re-check' : 'Verify'}</Button>
                  <Button size="icon" variant="ghost" className="text-red-500" aria-label="Remove domain" onClick={() => setDeleting(d)}><Trash2 className="h-4 w-4" /></Button>
                </div>
              </div>
              {d.status !== 'VERIFIED' && (
                <div className="mt-4 space-y-3">
                  {d.lastError && <p className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300"><AlertTriangle className="h-4 w-4" />{d.lastError}</p>}
                  <p className="flex items-center gap-1.5 text-xs font-medium"><Clock className="h-3.5 w-3.5" /> Add these records at your DNS provider, then click Verify.</p>
                  <Record {...d.instructions.txt} />
                  <Record {...d.instructions.cname} />
                  <p className="text-xs muted">{d.instructions.cname.note} {d.instructions.hosting}</p>
                </div>
              )}
              {d.status === 'VERIFIED' && <p className="mt-3 flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> Ownership verified. Choose this domain when creating a link. Make sure your host serves HTTPS for it.</p>}
            </Card>
          ))}
        </div>
      )}
      <Modal open={adding} onClose={() => setAdding(false)} title="Add a custom domain" description="Use a subdomain you control, such as go.yourbrand.com." footer={<><Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button><Button loading={saving} disabled={!hostname.trim()} onClick={add}>Add domain</Button></>}>
        <Field label="Domain" hint="Subdomains are easiest — apex domains need ALIAS/ANAME support from your DNS provider."><Input autoFocus value={hostname} onChange={(e) => setHostname(e.target.value)} placeholder="go.yourbrand.com" /></Field>
      </Modal>
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} danger title={`Remove ${deleting?.hostname}?`} description="Domains that still have links can't be removed — delete or move those links first." confirmLabel="Remove"
        onConfirm={async () => { try { await api.delete(`/domains/${deleting!.id}`); toast.success('Domain removed'); reload(); } catch (e) { toast.error(errorMessage(e)); } finally { setDeleting(null); } }} />
      <Modal open={Boolean(analytics)} onClose={() => setAnalytics(null)} title={`Analytics · ${analytics?.hostname}`} width="max-w-5xl">
        {analytics && <AnalyticsPanel scope={{ domainId: analytics.id }} />}
      </Modal>
    </>
  );
}
