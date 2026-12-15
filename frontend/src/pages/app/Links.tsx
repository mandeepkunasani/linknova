import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { BarChart3, Link2, Lock, MoreHorizontal, Pencil, Power, QrCode, Search, Trash2, FolderInput, CalendarClock, ShieldAlert } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, CopyButton, EmptyState, ErrorState, Input, Modal, PageHeader, Pagination, Select, Skeleton, STATUS_TONE, cn, DomainIcon } from '../../components/ui';
import { LinkForm } from '../../components/LinkForm';
import { api, errorMessage } from '../../lib/api';
import { useApi, useDebounced } from '../../lib/useApi';
import { fmt, fmtDate, timeAgo } from '../../lib/format';
import type { Folder, Link as LinkT, Paged } from '../../lib/types';

function RowMenu({ link, onEdit, onToggle, onDelete }: { link: LinkT; onEdit: () => void; onToggle: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const item = 'flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-white/[0.05]';
  return (
    <div className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <Button variant="ghost" size="icon" onClick={() => setOpen((o) => !o)} aria-label="Link actions"><MoreHorizontal className="h-4 w-4" /></Button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-44 overflow-hidden rounded-lg border border-zinc-200 bg-white py-1 shadow-xl animate-scale-in dark:border-white/10 dark:bg-ink-850">
          <button className={item} onClick={() => nav(`/app/links/${link.id}`)}><BarChart3 className="h-4 w-4 muted" /> Analytics</button>
          <button className={item} onClick={() => { setOpen(false); onEdit(); }}><Pencil className="h-4 w-4 muted" /> Edit</button>
          <button className={item} onClick={() => nav(`/app/qr?linkId=${link.id}`)}><QrCode className="h-4 w-4 muted" /> QR code</button>
          <button className={item} onClick={() => { setOpen(false); onToggle(); }}><Power className="h-4 w-4 muted" /> {link.isActive ? 'Disable' : 'Enable'}</button>
          <button className={cn(item, 'text-red-600 dark:text-red-400')} onClick={() => { setOpen(false); onDelete(); }}><Trash2 className="h-4 w-4" /> Delete</button>
        </div>
      )}
    </div>
  );
}

export default function Links() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('search') ?? '');
  const q = useDebounced(search, 300);
  const status = params.get('status') ?? '';
  const folderId = params.get('folderId') ?? '';
  const tag = params.get('tag') ?? '';
  const sort = params.get('sort') ?? 'createdAt';
  const page = Number(params.get('page') ?? 1);
  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    if (k !== 'page') p.delete('page');
    setParams(p, { replace: true });
  };
  const qs = useMemo(() => new URLSearchParams({ ...(q && { search: q }), ...(status && { status }), ...(folderId && { folderId }), ...(tag && { tag }), sort, page: String(page), pageSize: '15' }).toString(), [q, status, folderId, tag, sort, page]);
  const { data, loading, error, reload } = useApi<Paged<LinkT> & { totalPages: number }>(`/links?${qs}`);
  const folders = useApi<{ items: Folder[] }>('/folders');
  const meta = useApi<{ tags: { tag: string; count: number }[] }>('/links/meta');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<LinkT | null>(null);
  const [deleting, setDeleting] = useState<string[] | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTo, setMoveTo] = useState('');
  const [busy, setBusy] = useState(false);
  const items = data?.items ?? [];
  const allSelected = items.length > 0 && items.every((l) => selected.has(l.id));

  async function bulk(action: 'delete' | 'enable' | 'disable' | 'move', ids: string[], folder?: string | null) {
    setBusy(true);
    try {
      const { data: r } = await api.post('/links/bulk-action', { ids, action, folderId: folder });
      toast.success(`${r.affected} link(s) updated`);
      setSelected(new Set());
      reload();
      folders.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
      setDeleting(null);
      setMoveOpen(false);
    }
  }

  return (
    <>
      <PageHeader title="All links" description={data ? `${fmt(data.total)} link${data.total === 1 ? '' : 's'}` : 'Manage, edit and organise your short links.'} actions={<Link to="/app/create"><Button>Create link</Button></Link>} />
      <Card>
        <div className="flex flex-col gap-3 border-b border-zinc-200 p-3 lg:flex-row lg:items-center dark:border-white/[0.06]">
          <div className="relative flex-1"><Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 muted" /><Input className="pl-9" placeholder="Search by title, alias, URL or tag…" value={search} onChange={(e) => { setSearch(e.target.value); setParam('page', ''); }} /></div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Select className="sm:w-36" value={status} onChange={(e) => setParam('status', e.target.value)} aria-label="Status">
              <option value="">All statuses</option><option value="active">Active</option><option value="disabled">Disabled</option><option value="expired">Expired</option><option value="scheduled">Scheduled</option><option value="protected">Password</option><option value="flagged">Under review</option>
            </Select>
            <Select className="sm:w-36" value={folderId} onChange={(e) => setParam('folderId', e.target.value)} aria-label="Folder">
              <option value="">All folders</option><option value="none">No folder</option>{folders.data?.items.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </Select>
            <Select className="sm:w-32" value={tag} onChange={(e) => setParam('tag', e.target.value)} aria-label="Tag">
              <option value="">All tags</option>{meta.data?.tags.map((t) => <option key={t.tag} value={t.tag}>#{t.tag} ({t.count})</option>)}
            </Select>
            <Select className="sm:w-36" value={sort} onChange={(e) => setParam('sort', e.target.value)} aria-label="Sort">
              <option value="createdAt">Newest</option><option value="clicks">Most clicks</option><option value="lastClickedAt">Last clicked</option><option value="title">Title</option>
            </Select>
          </div>
        </div>

        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-brand-50/60 px-4 py-2 text-sm animate-fade-in dark:border-white/[0.06] dark:bg-brand-500/[0.06]">
            <span className="font-medium">{selected.size} selected</span>
            <div className="ml-auto flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => bulk('enable', [...selected])}>Enable</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => bulk('disable', [...selected])}>Disable</Button>
              <Button size="sm" variant="outline" disabled={busy} icon={<FolderInput className="h-3.5 w-3.5" />} onClick={() => setMoveOpen(true)}>Move</Button>
              <Button size="sm" variant="danger" disabled={busy} icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setDeleting([...selected])}>Delete</Button>
            </div>
          </div>
        )}

        {error ? <ErrorState message={error} onRetry={reload} /> : loading && !data ? (
          <div className="space-y-2 p-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : !items.length ? (
          <EmptyState icon={<Link2 className="h-5 w-5" />} title={q || status || folderId || tag ? 'No links match your filters' : 'No links yet'} description={q || status || folderId || tag ? 'Try clearing a filter.' : 'Create your first short link to see it here.'} action={!(q || status || folderId || tag) && <Link to="/app/create"><Button size="sm">Create link</Button></Link>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead className="border-b border-zinc-200 dark:border-white/[0.06]">
                <tr>
                  <th className="w-10 pl-4"><input type="checkbox" aria-label="Select all" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(items.map((l) => l.id)))} className="accent-brand-600" /></th>
                  <th className="table-head">Link</th><th className="table-head">Status</th><th className="table-head text-right">Clicks</th><th className="table-head">Created</th><th className="w-12" />
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
                {items.map((l) => (
                  <tr key={l.id} className={cn('group transition hover:bg-zinc-50/80 dark:hover:bg-white/[0.02]', selected.has(l.id) && 'bg-brand-50/40 dark:bg-brand-500/[0.04]')}>
                    <td className="pl-4"><input type="checkbox" aria-label={`Select ${l.code}`} checked={selected.has(l.id)} onChange={() => { const s = new Set(selected); if (s.has(l.id)) s.delete(l.id); else s.add(l.id); setSelected(s); }} className="accent-brand-600" /></td>
                    <td className="table-cell max-w-0 w-full">
                      <div className="flex items-center gap-3">
                        <DomainIcon url={l.destinationUrl} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Link to={`/app/links/${l.id}`} className="truncate font-medium text-brand-600 hover:underline dark:text-brand-300">{l.shortUrl.replace(/^https?:\/\//, '')}</Link>
                            <CopyButton value={l.shortUrl} className="opacity-60 group-hover:opacity-100" />
                            {l.hasPassword && <Lock className="h-3.5 w-3.5 muted" aria-label="Password protected" />}
                            {l.expiresAt && <CalendarClock className="h-3.5 w-3.5 muted" aria-label="Has expiration" />}
                            {l.moderationStatus !== 'NONE' && <ShieldAlert className="h-3.5 w-3.5 text-amber-500" aria-label="Under review" />}
                          </div>
                          <div className="truncate text-xs muted">{l.title && <span className="text-zinc-700 dark:text-zinc-300">{l.title} · </span>}{l.destinationUrl}</div>
                          {(l.tags.length > 0 || l.folder) && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {l.folder && <Badge><span className="h-1.5 w-1.5 rounded-full" style={{ background: l.folder.color }} />{l.folder.name}</Badge>}
                              {l.tags.slice(0, 4).map((t) => <button key={t} onClick={() => setParam('tag', t)}><Badge tone="brand">#{t}</Badge></button>)}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="table-cell"><Badge tone={STATUS_TONE[l.status]} dot>{l.status}</Badge></td>
                    <td className="table-cell text-right whitespace-nowrap"><div className="font-semibold tabular-nums">{fmt(l.clickCount)}</div><div className="text-[11px] muted">{l.lastClickedAt ? timeAgo(l.lastClickedAt) : 'no clicks'}</div></td>
                    <td className="table-cell text-xs whitespace-nowrap muted">{fmtDate(l.createdAt)}</td>
                    <td className="pr-3"><RowMenu link={l} onEdit={() => setEditing(l)} onDelete={() => setDeleting([l.id])} onToggle={() => bulk(l.isActive ? 'disable' : 'enable', [l.id])} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.totalPages > 1 && <Pagination page={page} totalPages={data.totalPages} total={data.total} onChange={(p) => setParam('page', String(p))} />}
      </Card>

      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title="Edit link" description={editing?.shortUrl} width="max-w-2xl">
        {editing && <LinkForm link={editing} submitLabel="Save changes" onSubmit={async (payload) => { await api.patch(`/links/${editing.id}`, payload); toast.success('Link updated'); setEditing(null); reload(); }} />}
      </Modal>
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} danger loading={busy} confirmLabel="Delete" title={`Delete ${deleting?.length ?? 0} link(s)?`} description="The short URLs stop working immediately and their analytics are removed. This cannot be undone." onConfirm={() => deleting && bulk('delete', deleting)} />
      <Modal open={moveOpen} onClose={() => setMoveOpen(false)} title={`Move ${selected.size} link(s)`} width="max-w-sm" footer={<><Button variant="ghost" onClick={() => setMoveOpen(false)}>Cancel</Button><Button loading={busy} onClick={() => bulk('move', [...selected], moveTo || null)}>Move</Button></>}>
        <Select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}><option value="">No folder</option>{folders.data?.items.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select>
      </Modal>
    </>
  );
}
