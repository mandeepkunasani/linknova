import { useEffect, useState, type FormEvent } from 'react';
import { ChevronDown, Lock, CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { Button, Field, Input, Select, Textarea, Toggle, cn, UpgradeNotice } from './ui';
import { api, errorMessage } from '../lib/api';
import { useApi, useDebounced } from '../lib/useApi';
import { fromLocalInput, toLocalInput } from '../lib/format';
import { useAuth } from '../store/auth';
import type { Campaign, Domain, Folder, Link } from '../lib/types';

export interface LinkFormValues {
  url: string;
  alias: string;
  domainId: string;
  title: string;
  description: string;
  tags: string;
  campaignName: string;
  folderId: string;
  expiresAt: string;
  activatesAt: string;
  password: string;
  removePassword: boolean;
  redirectType: 301 | 302;
  isActive: boolean;
}

const fromLink = (l?: Link): LinkFormValues => ({
  url: l?.destinationUrl ?? '',
  alias: l?.code ?? '',
  domainId: l?.domainId ?? '',
  title: l?.title ?? '',
  description: l?.description ?? '',
  tags: l?.tags.join(', ') ?? '',
  campaignName: l?.campaignName ?? '',
  folderId: l?.folderId ?? '',
  expiresAt: toLocalInput(l?.expiresAt),
  activatesAt: toLocalInput(l?.activatesAt),
  password: '',
  removePassword: false,
  redirectType: l?.redirectType ?? 302,
  isActive: l?.isActive ?? true,
});

export function toPayload(v: LinkFormValues, mode: 'create' | 'edit') {
  const tags = v.tags.split(',').map((t) => t.trim()).filter(Boolean);
  const base: Record<string, unknown> = {
    url: v.url.trim(),
    title: v.title.trim() || undefined,
    description: v.description.trim() || undefined,
    tags,
    campaignName: v.campaignName.trim() || undefined,
    folderId: v.folderId || null,
    expiresAt: fromLocalInput(v.expiresAt),
    activatesAt: fromLocalInput(v.activatesAt),
    redirectType: v.redirectType,
  };
  if (mode === 'create') {
    base.alias = v.alias.trim() || undefined;
    base.domainId = v.domainId || null;
    base.password = v.password || undefined;
  } else {
    base.isActive = v.isActive;
    if (v.removePassword) base.password = null;
    else if (v.password) base.password = v.password;
    if (!v.title.trim()) base.title = '';
    if (!v.description.trim()) base.description = '';
    base.campaignName = v.campaignName.trim();
  }
  return base;
}

function AliasStatus({ alias, domainId }: { alias: string; domainId: string }) {
  const debounced = useDebounced(alias.trim(), 400);
  const [state, setState] = useState<{ loading: boolean; available?: boolean; reason?: string | null }>({ loading: false });
  useEffect(() => {
    if (!debounced) return setState({ loading: false });
    let cancelled = false;
    setState({ loading: true });
    api.get('/links/check-alias', { params: { alias: debounced, domainId: domainId || undefined } })
      .then((r) => !cancelled && setState({ loading: false, ...r.data }))
      .catch(() => !cancelled && setState({ loading: false }));
    return () => {
      cancelled = true;
    };
  }, [debounced, domainId]);
  if (!alias.trim()) return null;
  if (state.loading) return <span className="flex items-center gap-1 text-xs muted"><Loader2 className="h-3 w-3 animate-spin" /> Checking…</span>;
  if (state.available) return <span className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="h-3 w-3" /> Available</span>;
  if (state.available === false) return <span className="flex items-center gap-1 text-xs text-red-500"><XCircle className="h-3 w-3" /> {state.reason}</span>;
  return null;
}

export function LinkForm({ link, onSubmit, submitLabel = 'Create link', compact }: { link?: Link; onSubmit: (payload: Record<string, unknown>) => Promise<void>; submitLabel?: string; compact?: boolean }) {
  const mode = link ? 'edit' : 'create';
  const limits = useAuth((s) => s.limits);
  const [v, setV] = useState<LinkFormValues>(() => fromLink(link));
  const [advanced, setAdvanced] = useState(Boolean(link) || !compact);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const folders = useApi<{ items: Folder[] }>('/folders');
  const domains = useApi<{ items: Domain[] }>(limits?.customDomains ? '/domains' : null);
  const campaigns = useApi<{ items: Campaign[] }>(limits?.campaigns ? '/campaigns' : null);
  const set = <K extends keyof LinkFormValues>(k: K, val: LinkFormValues[K]) => setV((p) => ({ ...p, [k]: val }));
  const verifiedDomains = domains.data?.items.filter((d) => d.status === 'VERIFIED') ?? [];
  const config = useApi<{ shortBaseUrl: string }>('/public/config');
  const shortBase = config.data?.shortBaseUrl.replace(/^https?:\/\//, '').replace(/\/$/, '') ?? 'default domain';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSubmit(toPayload(v, mode));
      if (mode === 'create') setV(fromLink());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <Field label="Destination URL">
        <Input required autoFocus={mode === 'create'} placeholder="https://example.com/products/category/electronics/smartphones" value={v.url} onChange={(e) => set('url', e.target.value)} className="h-11 text-[15px]" />
      </Field>

      {mode === 'create' && (
        <div className="grid gap-4 sm:grid-cols-[minmax(0,220px)_1fr]">
          <Field label="Domain" hint={!limits?.customDomains ? <UpgradeNotice feature="Custom domains" plan="Business" compact /> : undefined}>
            <Select value={v.domainId} onChange={(e) => set('domainId', e.target.value)} disabled={!verifiedDomains.length}>
              <option value="">{shortBase}</option>
              {verifiedDomains.map((d) => <option key={d.id} value={d.id}>{d.hostname}</option>)}
            </Select>
          </Field>
          <Field label={<span className="flex items-center justify-between">Custom alias (optional) {v.alias && <AliasStatus alias={v.alias} domainId={v.domainId} />}</span>} hint={!limits?.customAliases ? <span className="flex items-center gap-2">A random code is generated on your plan. <UpgradeNotice feature="Custom aliases" compact /></span> : 'Letters, numbers, - and _. Leave empty for a random code.'}>
            <Input placeholder="my-product" value={v.alias} disabled={!limits?.customAliases} onChange={(e) => set('alias', e.target.value.replace(/\s/g, '-'))} />
          </Field>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Title"><Input placeholder="Smartphone launch page" value={v.title} onChange={(e) => set('title', e.target.value)} maxLength={200} /></Field>
        <Field label="Tags" hint="Comma separated"><Input placeholder="launch, electronics" value={v.tags} onChange={(e) => set('tags', e.target.value)} /></Field>
      </div>

      <button type="button" onClick={() => setAdvanced((a) => !a)} className="flex items-center gap-1.5 text-sm font-medium text-brand-600 dark:text-brand-300">
        <ChevronDown className={cn('h-4 w-4 transition', advanced && 'rotate-180')} /> {advanced ? 'Hide' : 'Show'} advanced options
      </button>

      {advanced && (
        <div className="space-y-4 rounded-xl border border-zinc-200 p-4 animate-fade-in dark:border-white/[0.07]">
          <Field label="Description"><Textarea rows={2} value={v.description} onChange={(e) => set('description', e.target.value)} maxLength={1000} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Folder">
              <Select value={v.folderId} onChange={(e) => set('folderId', e.target.value)}>
                <option value="">No folder</option>
                {folders.data?.items.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </Select>
            </Field>
            <Field label="Campaign" hint={limits?.campaigns ? 'Pick an existing campaign or type a new name' : 'Stored as a label. Campaign tracking is on Pro.'}>
              <Input list="campaign-options" value={v.campaignName} onChange={(e) => set('campaignName', e.target.value)} placeholder="Diwali Sale 2026" />
              <datalist id="campaign-options">{campaigns.data?.items.map((c) => <option key={c.id} value={c.name} />)}</datalist>
            </Field>
            <Field label="Activate at (optional)" hint="Link returns 'not active yet' before this time"><Input type="datetime-local" value={v.activatesAt} onChange={(e) => set('activatesAt', e.target.value)} /></Field>
            <Field label="Expires at (optional)" hint="Visitors see an 'expired' page afterwards"><Input type="datetime-local" value={v.expiresAt} onChange={(e) => set('expiresAt', e.target.value)} /></Field>
            <Field label={<span className="flex items-center gap-1.5"><Lock className="h-3 w-3" /> Password protection</span>} hint={!limits?.passwordProtection ? <UpgradeNotice feature="Password protection" compact /> : mode === 'edit' && link?.hasPassword ? 'A password is set. Enter a new one to change it.' : 'Visitors must enter this password'}>
              <Input type="password" autoComplete="new-password" value={v.password} disabled={!limits?.passwordProtection || v.removePassword} onChange={(e) => set('password', e.target.value)} placeholder={link?.hasPassword ? '••••••••' : ''} />
              {mode === 'edit' && link?.hasPassword && <div className="mt-2"><Toggle checked={v.removePassword} onChange={(x) => set('removePassword', x)} label={<span className="text-xs">Remove password</span>} /></div>}
            </Field>
            <Field label="Redirect type" hint="302 is best for links you may edit; 301 is cached by browsers">
              <Select value={v.redirectType} onChange={(e) => set('redirectType', Number(e.target.value) as 301 | 302)}>
                <option value={302}>302 — Temporary (recommended)</option>
                <option value={301}>301 — Permanent</option>
              </Select>
            </Field>
          </div>
          {mode === 'edit' && <Toggle checked={v.isActive} onChange={(x) => set('isActive', x)} label="Link enabled" />}
        </div>
      )}

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-400">{error}</p>}
      <div className="flex justify-end"><Button type="submit" size="lg" loading={saving}>{submitLabel}</Button></div>
    </form>
  );
}
