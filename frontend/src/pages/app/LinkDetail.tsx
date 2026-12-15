import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { ArrowLeft, ExternalLink, Pencil, QrCode, Trash2, Lock, CalendarClock, ShieldAlert } from 'lucide-react';
import { Badge, Button, Card, ConfirmDialog, CopyButton, ErrorState, Modal, Skeleton, STATUS_TONE, Toggle } from '../../components/ui';
import { AnalyticsPanel } from '../../components/AnalyticsPanel';
import { LinkForm } from '../../components/LinkForm';
import { api, errorMessage } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { fmtDateTime } from '../../lib/format';
import type { Link as LinkT } from '../../lib/types';

export default function LinkDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data, loading, error, reload, setData } = useApi<{ link: LinkT }>(`/links/${id}`);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const link = data?.link;
  if (error) return <Card><ErrorState message={error} onRetry={reload} /></Card>;
  if (loading && !link) return <div className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-80" /></div>;
  if (!link) return null;

  async function toggle(v: boolean) {
    try {
      const { data: r } = await api.patch(`/links/${link!.id}`, { isActive: v });
      setData({ link: r.link });
      toast.success(v ? 'Link enabled' : 'Link disabled');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <>
      <Link to="/app/links" className="mb-4 inline-flex items-center gap-1.5 text-sm muted hover:text-zinc-900 dark:hover:text-white"><ArrowLeft className="h-4 w-4" /> All links</Link>
      <Card className="mb-6 p-5 animate-slide-up">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-semibold">{link.title ?? `/${link.code}`}</h1>
              <Badge tone={STATUS_TONE[link.status]} dot>{link.status}</Badge>
              {link.hasPassword && <Badge><Lock className="h-3 w-3" /> Password</Badge>}
              {link.redirectType === 301 && <Badge>301</Badge>}
            </div>
            <div className="mt-2 flex items-center gap-1.5">
              <a href={link.shortUrl} target="_blank" rel="noreferrer" className="font-medium text-brand-600 hover:underline dark:text-brand-300">{link.shortUrl.replace(/^https?:\/\//, '')}</a>
              <CopyButton value={link.shortUrl} />
            </div>
            <a href={link.destinationUrl} target="_blank" rel="noreferrer noopener" className="mt-1 flex items-center gap-1 truncate text-sm muted hover:underline">{link.destinationUrl}<ExternalLink className="h-3 w-3 shrink-0" /></a>
            {link.description && <p className="mt-2 max-w-2xl text-sm muted">{link.description}</p>}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {link.folder && <Badge><span className="h-1.5 w-1.5 rounded-full" style={{ background: link.folder.color }} />{link.folder.name}</Badge>}
              {link.campaigns?.map((c) => <Link key={c.id} to={`/app/campaigns/${c.id}`}><Badge tone="blue">{c.name}</Badge></Link>)}
              {!link.campaigns?.length && link.campaignName && <Badge tone="blue">{link.campaignName}</Badge>}
              {link.tags.map((t) => <Badge key={t} tone="brand">#{t}</Badge>)}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs muted">
              <span>Created {fmtDateTime(link.createdAt)}</span>
              {link.activatesAt && <span className="flex items-center gap-1"><CalendarClock className="h-3 w-3" /> Activates {fmtDateTime(link.activatesAt)}</span>}
              {link.expiresAt && <span className="flex items-center gap-1"><CalendarClock className="h-3 w-3" /> Expires {fmtDateTime(link.expiresAt)}</span>}
            </div>
            {link.moderationStatus !== 'NONE' && (
              <div className="mt-3 flex gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <div>{link.moderationStatus === 'BLOCKED' ? 'This link was blocked by trust & safety and does not redirect.' : 'This link is under review; visitors see a warning before continuing.'}{link.riskReasons.length > 0 && <ul className="mt-1 list-disc pl-4">{link.riskReasons.map((r) => <li key={r}>{r}</li>)}</ul>}</div>
              </div>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Toggle checked={link.isActive} onChange={toggle} label={<span className="text-xs">Enabled</span>} />
            <Button variant="outline" size="sm" icon={<QrCode className="h-3.5 w-3.5" />} onClick={() => nav(`/app/qr?linkId=${link.id}`)}>QR</Button>
            <Button variant="outline" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditing(true)}>Edit</Button>
            <Button variant="ghost" size="sm" className="text-red-600 dark:text-red-400" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setDeleting(true)}>Delete</Button>
          </div>
        </div>
      </Card>
      <AnalyticsPanel scope={{ linkId: link.id }} showTopLinks={false} />
      <Modal open={editing} onClose={() => setEditing(false)} title="Edit link" description="The short code can't change, so printed QR codes keep working." width="max-w-2xl">
        <LinkForm link={link} submitLabel="Save changes" onSubmit={async (payload) => { const { data: r } = await api.patch(`/links/${link.id}`, payload); setData({ link: r.link }); setEditing(false); toast.success('Link updated'); }} />
      </Modal>
      <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} danger title="Delete this link?" description="The short URL stops working immediately and its analytics are removed." confirmLabel="Delete link"
        onConfirm={async () => { try { await api.delete(`/links/${link.id}`); toast.success('Link deleted'); nav('/app/links'); } catch (e) { toast.error(errorMessage(e)); } }} />
    </>
  );
}
