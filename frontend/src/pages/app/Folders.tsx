import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { FolderOpen, Pencil, Plus, Trash2, Inbox } from 'lucide-react';
import { Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Skeleton } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { fmt } from '../../lib/format';
import type { Folder } from '../../lib/types';

const COLORS = ['#6366f1', '#ec4899', '#14b8a6', '#f59e0b', '#ef4444', '#22c55e', '#0ea5e9', '#a855f7'];

export default function Folders() {
  const { data, loading, error, reload } = useApi<{ items: Folder[]; unfiled: number }>('/folders');
  const [form, setForm] = useState<{ id?: string; name: string; color: string } | null>(null);
  const [deleting, setDeleting] = useState<Folder | null>(null);
  const [saving, setSaving] = useState(false);
  async function save() {
    if (!form) return;
    setSaving(true);
    try {
      if (form.id) await api.patch(`/folders/${form.id}`, { name: form.name, color: form.color });
      else await api.post('/folders', { name: form.name, color: form.color });
      toast.success(form.id ? 'Folder updated' : 'Folder created');
      setForm(null);
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <PageHeader title="Folders" description="Organise links by team, client or channel." actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ name: '', color: COLORS[0] })}>New folder</Button>} />
      {error ? <Card><ErrorState message={error} onRetry={reload} /></Card> : loading && !data ? <div className="grid gap-4 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}</div> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data?.items.map((f) => (
            <Card key={f.id} className="group p-5 transition hover:shadow-lg animate-slide-up">
              <div className="flex items-start justify-between">
                <Link to={`/app/links?folderId=${f.id}`} className="flex items-center gap-3">
                  <div className="grid h-10 w-10 place-items-center rounded-lg" style={{ background: `${f.color}22`, color: f.color }}><FolderOpen className="h-5 w-5" /></div>
                  <div><div className="font-semibold group-hover:underline">{f.name}</div><div className="text-xs muted">{fmt(f.linkCount)} links · {fmt(f.clicks)} clicks</div></div>
                </Link>
                <div className="flex opacity-60 transition group-hover:opacity-100">
                  <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Rename" onClick={() => setForm({ id: f.id, name: f.name, color: f.color })}><Pencil className="h-3.5 w-3.5" /></Button>
                  <Button size="icon" variant="ghost" className="h-8 w-8 text-red-500" aria-label="Delete" onClick={() => setDeleting(f)}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              </div>
            </Card>
          ))}
          <Link to="/app/links?folderId=none">
            <Card className="flex items-center gap-3 border-dashed p-5 transition hover:shadow-lg">
              <div className="grid h-10 w-10 place-items-center rounded-lg bg-zinc-100 dark:bg-white/[0.05]"><Inbox className="h-5 w-5 muted" /></div>
              <div><div className="font-semibold">Unfiled</div><div className="text-xs muted">{fmt(data?.unfiled)} links without a folder</div></div>
            </Card>
          </Link>
          {!data?.items.length && <Card className="sm:col-span-2"><EmptyState icon={<FolderOpen className="h-5 w-5" />} title="No folders yet" description="Folders help you find links quickly and filter analytics." /></Card>}
        </div>
      )}
      <Modal open={Boolean(form)} onClose={() => setForm(null)} title={form?.id ? 'Edit folder' : 'New folder'} width="max-w-sm" footer={<><Button variant="ghost" onClick={() => setForm(null)}>Cancel</Button><Button loading={saving} disabled={!form?.name.trim()} onClick={save}>Save</Button></>}>
        {form && <div className="space-y-4"><Field label="Name"><Input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={60} /></Field>
          <div><span className="label">Colour</span><div className="flex flex-wrap gap-2">{COLORS.map((c) => <button key={c} type="button" onClick={() => setForm({ ...form, color: c })} className={`h-7 w-7 rounded-full transition ${form.color === c ? 'ring-2 ring-offset-2 ring-zinc-900 dark:ring-white dark:ring-offset-ink-900' : ''}`} style={{ background: c }} aria-label={c} />)}</div></div></div>}
      </Modal>
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} danger title={`Delete "${deleting?.name}"?`} description="Links inside are kept and become unfiled." confirmLabel="Delete folder" onConfirm={async () => { await api.delete(`/folders/${deleting!.id}`); setDeleting(null); toast.success('Folder deleted'); reload(); }} />
    </>
  );
}
