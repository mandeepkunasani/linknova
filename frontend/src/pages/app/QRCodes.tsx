import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Download, ImagePlus, Pencil, Plus, QrCode, ScanLine, Trash2, X } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Select, Skeleton, Spinner, UpgradeNotice } from '../../components/ui';
import { api, download, errorMessage } from '../../lib/api';
import { useApi, useDebounced } from '../../lib/useApi';
import { fmt, timeAgo } from '../../lib/format';
import { useAuth } from '../../store/auth';
import type { Link, Paged, QRCodeItem } from '../../lib/types';

function useAuthedImage(path: string | null, deps: unknown[] = []) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let revoked = false;
    let obj: string | null = null;
    api.get(path, { responseType: 'blob' }).then((r) => {
      if (revoked) return;
      obj = URL.createObjectURL(r.data as Blob);
      setUrl(obj);
    }).catch(() => setUrl(null));
    return () => {
      revoked = true;
      if (obj) URL.revokeObjectURL(obj);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  return url;
}

function QrThumb({ qr }: { qr: QRCodeItem }) {
  const src = useAuthedImage(`/qr/${qr.id}/download?format=svg`, [qr.fgColor, qr.bgColor, qr.logoUrl, qr.errorCorrection, qr.margin]);
  return <div className="grid aspect-square place-items-center rounded-lg p-3" style={{ background: qr.bgColor }}>{src ? <img src={src} alt={`QR code for ${qr.link.shortUrl}`} className="h-full w-full" /> : <Spinner />}</div>;
}

interface Design { linkId: string; name: string; fgColor: string; bgColor: string; size: number; margin: number; errorCorrection: 'L' | 'M' | 'Q' | 'H'; logoUrl: string | null }
const PRESETS = [['#000000', '#ffffff'], ['#312e81', '#eef2ff'], ['#0f766e', '#f0fdfa'], ['#9d174d', '#fdf2f8'], ['#ffffff', '#111827'], ['#1d4ed8', '#ffffff']];

function Designer({ initial, editingId, onClose, onSaved }: { initial: Design; editingId?: string; onClose: () => void; onSaved: () => void }) {
  const limits = useAuth((s) => s.limits);
  const links = useApi<Paged<Link>>('/links?pageSize=100');
  const [d, setD] = useState<Design>(initial);
  const [preview, setPreview] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const debounced = useDebounced(d, 350);
  const set = <K extends keyof Design>(k: K, v: Design[K]) => setD((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    if (!debounced.linkId) return;
    let obj: string | null = null;
    let stale = false;
    api.post('/qr/preview', { ...debounced, size: Math.min(debounced.size, 512), format: 'png' }, { responseType: 'blob' })
      .then((r) => {
        if (stale) return;
        obj = URL.createObjectURL(r.data as Blob);
        setPreview(obj);
        setPreviewError(null);
      })
      .catch(async (e) => {
        const blob = e?.response?.data as Blob | undefined;
        let msg = errorMessage(e);
        if (blob instanceof Blob) {
          try { msg = JSON.parse(await blob.text()).error.message; } catch { /* keep */ }
        }
        if (!stale) setPreviewError(msg);
      });
    return () => {
      stale = true;
      if (obj) URL.revokeObjectURL(obj);
    };
  }, [debounced]);

  async function uploadLogo(file: File) {
    if (file.size > 500_000) return toast.error('Logo must be under 500 KB');
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(file); });
      const { data } = await api.post('/qr/logo', { dataUrl });
      set('logoUrl', data.url);
      toast.success('Logo added — error correction set to High automatically');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    setSaving(true);
    try {
      if (editingId) {
        const { linkId: _ignored, ...rest } = d;
        await api.patch(`/qr/${editingId}`, rest);
      } else await api.post('/qr', d);
      toast.success(editingId ? 'QR code updated' : 'QR code saved');
      onSaved();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={editingId ? 'Edit QR code' : 'Design a QR code'} width="max-w-3xl"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving} disabled={!d.linkId || !d.name.trim() || Boolean(previewError)}>{editingId ? 'Save changes' : 'Save QR code'}</Button></>}>
      <div className="grid gap-6 md:grid-cols-[1fr_280px]">
        <div className="space-y-4">
          <Field label="Short link">
            <Select value={d.linkId} disabled={Boolean(editingId)} onChange={(e) => { const l = links.data?.items.find((x) => x.id === e.target.value); setD({ ...d, linkId: e.target.value, name: d.name || (l?.title ?? `/${l?.code}`) }); }}>
              <option value="">Select a link…</option>
              {links.data?.items.map((l) => <option key={l.id} value={l.id}>{l.title ? `${l.title} — ` : ''}{l.shortUrl.replace(/^https?:\/\//, '')}</option>)}
            </Select>
          </Field>
          <Field label="Name"><Input value={d.name} onChange={(e) => set('name', e.target.value)} placeholder="Poster QR" maxLength={100} /></Field>
          <div>
            <span className="label">Colour presets</span>
            <div className="flex flex-wrap gap-2">{PRESETS.map(([fg, bg]) => <button key={fg + bg} type="button" onClick={() => setD({ ...d, fgColor: fg, bgColor: bg })} className="h-8 w-8 rounded-lg ring-1 ring-zinc-300 transition hover:scale-110 dark:ring-white/20" style={{ background: `linear-gradient(135deg, ${fg} 50%, ${bg} 50%)` }} aria-label={`${fg} on ${bg}`} />)}</div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Foreground"><div className="flex gap-2"><input type="color" value={d.fgColor} onChange={(e) => set('fgColor', e.target.value)} className="h-9 w-10 cursor-pointer rounded border-0 bg-transparent" /><Input value={d.fgColor} onChange={(e) => set('fgColor', e.target.value)} className="mono" /></div></Field>
            <Field label="Background"><div className="flex gap-2"><input type="color" value={d.bgColor} onChange={(e) => set('bgColor', e.target.value)} className="h-9 w-10 cursor-pointer rounded border-0 bg-transparent" /><Input value={d.bgColor} onChange={(e) => set('bgColor', e.target.value)} className="mono" /></div></Field>
            <Field label={`Size: ${d.size}px`}><input type="range" min={128} max={2048} step={64} value={d.size} onChange={(e) => set('size', Number(e.target.value))} className="w-full accent-brand-600" /></Field>
            <Field label={`Quiet zone: ${d.margin}`}><input type="range" min={0} max={10} value={d.margin} onChange={(e) => set('margin', Number(e.target.value))} className="w-full accent-brand-600" /></Field>
            <Field label="Error correction" hint={d.logoUrl ? 'Forced to High when a logo is used' : 'Higher survives more damage'}>
              <Select value={d.logoUrl ? 'H' : d.errorCorrection} disabled={Boolean(d.logoUrl)} onChange={(e) => set('errorCorrection', e.target.value as Design['errorCorrection'])}>
                <option value="L">Low (7%)</option><option value="M">Medium (15%)</option><option value="Q">Quartile (25%)</option><option value="H">High (30%)</option>
              </Select>
            </Field>
            <Field label="Brand logo">
              {!limits?.qrLogos ? <div className="pt-2"><UpgradeNotice feature="QR logos" compact /></div> : d.logoUrl ? (
                <div className="flex items-center gap-2"><img src={d.logoUrl} className="h-9 w-9 rounded border border-zinc-200 object-contain dark:border-white/10" alt="Logo" /><Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} onClick={() => set('logoUrl', null)}>Remove</Button></div>
              ) : (
                <label className="flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 text-xs muted hover:border-brand-400 dark:border-white/15">
                  {uploading ? <Spinner className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />} Upload PNG/JPG/WebP
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && uploadLogo(e.target.files[0])} />
                </label>
              )}
            </Field>
          </div>
        </div>
        <div>
          <span className="label">Live preview</span>
          <div className="grid aspect-square place-items-center overflow-hidden rounded-xl border border-zinc-200 p-2 dark:border-white/10" style={{ background: d.bgColor }}>
            {!d.linkId ? <p className="px-6 text-center text-xs text-zinc-500">Choose a link to preview</p> : previewError ? <p className="px-6 text-center text-xs text-red-500">{previewError}</p> : preview ? <img src={preview} alt="QR preview" className="h-full w-full" /> : <Spinner />}
          </div>
          <p className="mt-2 text-[11px] muted">Scans include a QR identifier so they're counted separately from regular clicks. Test-scan before printing.</p>
        </div>
      </div>
    </Modal>
  );
}

export default function QRCodes() {
  const [params, setParams] = useSearchParams();
  const { data, loading, error, reload } = useApi<{ items: QRCodeItem[]; limit: number }>('/qr');
  const [designer, setDesigner] = useState<{ initial: Design; id?: string } | null>(null);
  const [deleting, setDeleting] = useState<QRCodeItem | null>(null);
  const blank = (linkId = ''): Design => ({ linkId, name: '', fgColor: '#000000', bgColor: '#ffffff', size: 512, margin: 2, errorCorrection: 'M', logoUrl: null });

  useEffect(() => {
    const linkId = params.get('linkId');
    if (linkId) {
      setDesigner({ initial: blank(linkId) });
      params.delete('linkId');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  return (
    <>
      <PageHeader title="QR codes" description={data ? `${data.items.length} of ${fmt(data.limit)} saved QR codes on your plan` : 'Branded QR codes for your short links.'} actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setDesigner({ initial: blank() })}>New QR code</Button>} />
      {error ? <Card><ErrorState message={error} onRetry={reload} /></Card> : loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-80" />)}</div>
      ) : !data?.items.length ? (
        <Card><EmptyState icon={<QrCode className="h-5 w-5" />} title="No QR codes yet" description="Design a QR code for any short link — custom colours, logos, PNG and SVG downloads." action={<Button size="sm" onClick={() => setDesigner({ initial: blank() })}>Design QR code</Button>} /></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {data.items.map((qr) => (
            <Card key={qr.id} className="group flex flex-col p-3 transition hover:-translate-y-0.5 hover:shadow-lg animate-slide-up">
              <QrThumb qr={qr} />
              <div className="mt-3 flex items-start justify-between gap-2 px-1">
                <div className="min-w-0"><div className="truncate text-sm font-semibold">{qr.name}</div><div className="truncate text-xs text-brand-600 dark:text-brand-300">{qr.link.shortUrl.replace(/^https?:\/\//, '')}</div></div>
                <Badge tone="brand"><ScanLine className="h-3 w-3" />{fmt(qr.scanCount)}</Badge>
              </div>
              <div className="mt-1 px-1 text-[11px] muted">Created {timeAgo(qr.createdAt)} · {qr.size}px · EC {qr.logoUrl ? 'H' : qr.errorCorrection}</div>
              <div className="mt-3 flex gap-1.5">
                <Button size="sm" variant="outline" className="flex-1" icon={<Download className="h-3.5 w-3.5" />} onClick={() => download(`/qr/${qr.id}/download?format=png`, 'qr.png').catch((e) => toast.error(errorMessage(e)))}>PNG</Button>
                <Button size="sm" variant="outline" className="flex-1" icon={<Download className="h-3.5 w-3.5" />} onClick={() => download(`/qr/${qr.id}/download?format=svg`, 'qr.svg').catch((e) => toast.error(errorMessage(e)))}>SVG</Button>
                <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Edit" onClick={() => setDesigner({ id: qr.id, initial: { linkId: qr.link.id, name: qr.name, fgColor: qr.fgColor, bgColor: qr.bgColor, size: qr.size, margin: qr.margin, errorCorrection: qr.errorCorrection, logoUrl: qr.logoUrl } })}><Pencil className="h-3.5 w-3.5" /></Button>
                <Button size="icon" variant="ghost" className="h-8 w-8 text-red-500" aria-label="Delete" onClick={() => setDeleting(qr)}><Trash2 className="h-3.5 w-3.5" /></Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      {designer && <Designer initial={designer.initial} editingId={designer.id} onClose={() => setDesigner(null)} onSaved={() => { setDesigner(null); reload(); }} />}
      <ConfirmDialog open={Boolean(deleting)} onClose={() => setDeleting(null)} danger title="Delete QR code?" description="Printed copies will still open the short link, but scans will be counted as regular clicks." confirmLabel="Delete"
        onConfirm={async () => { await api.delete(`/qr/${deleting!.id}`); setDeleting(null); toast.success('QR code deleted'); reload(); }} />
    </>
  );
}
