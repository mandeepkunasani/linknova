import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { CheckCircle2, ExternalLink, FileSpreadsheet, QrCode, Upload, XCircle } from 'lucide-react';
import { Button, Card, CardHeader, CopyButton, PageHeader, Tabs, Textarea, UpgradeNotice, Badge } from '../../components/ui';
import { LinkForm } from '../../components/LinkForm';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../store/auth';
import type { Link as LinkT } from '../../lib/types';

function parseBulk(text: string) {
  // Accepts "url", "url,alias", "url,alias,title" per line, or CSV with a header row containing "url".
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const split = (line: string) => {
    const out: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q && c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = !q;
      else if (c === ',' && !q) { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    out.push(cur.trim());
    return out;
  };
  let header = ['url', 'alias', 'title', 'tags', 'campaignName'];
  if (/(^|,)\s*"?url"?\s*(,|$)/i.test(lines[0])) header = split(lines.shift()!).map((h) => { const k = h.toLowerCase().replace(/[^a-z]/g, ''); return k === 'campaign' ? 'campaignname' : k; });
  else header = header.map((h) => h.toLowerCase());
  return lines.map((l) => {
    const cells = split(l);
    const row: Record<string, unknown> = {};
    header.forEach((h, i) => {
      const v = cells[i];
      if (!v) return;
      if (h === 'tags') row.tags = v.split(/[;|]/).map((t) => t.trim()).filter(Boolean);
      else if (['url', 'alias', 'title', 'description'].includes(h)) row[h] = v;
      else if (h === 'campaignname') row.campaignName = v;
    });
    return row;
  });
}

function BulkCreate() {
  const limits = useAuth((s) => s.limits);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<{ index: number; ok: boolean; link?: LinkT; error?: string }[] | null>(null);
  if (!limits?.bulkCreate) return <UpgradeNotice feature="Bulk link creation" plan="Business" />;
  const rows = parseBulk(text);
  async function run() {
    setBusy(true);
    try {
      const { data } = await api.post('/links/bulk', { links: rows });
      setResults(data.results);
      toast.success(`${data.created} created, ${data.failed} failed`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function exportResults() {
    if (!results) return;
    const csv = ['row,status,short_url,destination,error', ...results.map((r) => [r.index + 1, r.ok ? 'created' : 'failed', r.link?.shortUrl ?? '', r.link?.destinationUrl ?? (rows[r.index]?.url as string) ?? '', r.error ?? ''].map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'bulk-results.csv';
    a.click();
  }
  return (
    <div className="space-y-4">
      <p className="text-sm muted">Paste one URL per line, or CSV with columns <code className="mono">url, alias, title, tags, campaign</code> (tags separated by <code className="mono">;</code>). Up to {limits.bulkMax} rows per batch.</p>
      <Textarea rows={10} className="font-mono text-xs" placeholder={'url,alias,title,tags\nhttps://example.com/a,spring-a,Spring A,sale;email\nhttps://example.com/b'} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-brand-600 dark:text-brand-300">
          <Upload className="h-4 w-4" /> Upload .csv
          <input type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} />
        </label>
        <div className="flex items-center gap-3"><span className="text-xs muted">{rows.length} row(s) detected</span><Button onClick={run} loading={busy} disabled={!rows.length || rows.length > limits.bulkMax} icon={<FileSpreadsheet className="h-4 w-4" />}>Create {rows.length || ''} links</Button></div>
      </div>
      {results && (
        <Card>
          <CardHeader title="Results" description={`${results.filter((r) => r.ok).length} created · ${results.filter((r) => !r.ok).length} failed`} action={<Button size="sm" variant="outline" onClick={exportResults}>Download CSV</Button>} />
          <div className="max-h-80 divide-y divide-zinc-100 overflow-y-auto dark:divide-white/[0.05]">
            {results.map((r) => (
              <div key={r.index} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                {r.ok ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" /> : <XCircle className="h-4 w-4 shrink-0 text-red-500" />}
                <span className="w-8 text-xs muted">#{r.index + 1}</span>
                {r.ok ? <><span className="truncate font-medium text-brand-600 dark:text-brand-300">{r.link!.shortUrl}</span><CopyButton value={r.link!.shortUrl} /></> : <span className="truncate text-red-500">{r.error} <span className="muted">— {String(rows[r.index]?.url ?? '')}</span></span>}
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

export default function CreateLink() {
  const [tab, setTab] = useState<'single' | 'bulk'>('single');
  const [created, setCreated] = useState<LinkT | null>(null);
  const nav = useNavigate();
  return (
    <>
      <PageHeader title="Create short link" description="Shorten, brand and track any URL." actions={<Tabs value={tab} onChange={setTab} items={[{ value: 'single', label: 'Single link' }, { value: 'bulk', label: 'Bulk create' }]} />} />
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Card className="p-5 sm:p-6">
          {tab === 'single' ? (
            <LinkForm compact onSubmit={async (payload) => {
              const { data } = await api.post('/links', payload);
              setCreated(data.link);
              toast.success('Short link created');
            }} />
          ) : <BulkCreate />}
        </Card>
        <div className="space-y-5">
          {created ? (
            <Card className="overflow-hidden animate-scale-in">
              <div className="bg-gradient-to-br from-brand-600 to-cyan-600 p-5 text-white">
                <div className="flex items-center gap-2 text-sm font-medium opacity-90"><CheckCircle2 className="h-4 w-4" /> Link ready</div>
                <div className="mt-2 flex items-center gap-2"><span className="truncate text-lg font-semibold">{created.shortUrl.replace(/^https?:\/\//, '')}</span><CopyButton value={created.shortUrl} className="text-white/80 hover:bg-white/15 hover:text-white" /></div>
                <div className="mt-1 truncate text-xs opacity-75">→ {created.destinationUrl}</div>
              </div>
              <div className="space-y-2 p-4">
                {created.moderationStatus === 'FLAGGED' && <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">This destination was flagged for review ({created.riskReasons.join('; ')}). Visitors see a warning page until it's approved.</p>}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => nav(`/app/qr?linkId=${created.id}`)} icon={<QrCode className="h-3.5 w-3.5" />}>Make QR code</Button>
                  <Link to={`/app/links/${created.id}`}><Button size="sm" variant="outline">View analytics</Button></Link>
                  <a href={created.shortUrl} target="_blank" rel="noreferrer"><Button size="sm" variant="ghost" icon={<ExternalLink className="h-3.5 w-3.5" />}>Open</Button></a>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">{created.tags.map((t) => <Badge key={t}>#{t}</Badge>)}</div>
              </div>
            </Card>
          ) : (
            <Card className="p-5">
              <h3 className="text-sm font-semibold">Example</h3>
              <dl className="mt-3 space-y-3 text-xs">
                <div><dt className="muted">Original</dt><dd className="mt-0.5 break-all mono">https://example.com/products/category/electronics/smartphones</dd></div>
                <div><dt className="muted">Short</dt><dd className="mt-0.5 mono text-brand-600 dark:text-brand-300">linknova.com/a8Xk92</dd></div>
                <div><dt className="muted">Custom alias</dt><dd className="mt-0.5 mono text-brand-600 dark:text-brand-300">linknova.com/my-product</dd></div>
              </dl>
            </Card>
          )}
          <Card className="p-5 text-xs muted">
            <p className="font-medium text-zinc-700 dark:text-zinc-300">Safety checks</p>
            <p className="mt-1">Every destination is validated (http/https only, no private networks) and scored for phishing signals. High-risk URLs are refused; borderline ones show visitors a warning until reviewed.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
