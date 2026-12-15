import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router';
import {
  LayoutDashboard, PlusCircle, Link2, QrCode, BarChart3, Megaphone, Globe, FolderOpen, KeyRound, Settings, CreditCard, Bell, Moon, Sun, LogOut, Menu, X, Shield, MailWarning, ChevronDown,
} from 'lucide-react';
import { toast } from 'sonner';
import { Logo } from '../components/Logo';
import { Badge, Button, cn } from '../components/ui';
import { useAuth } from '../store/auth';
import { useTheme } from '../store/theme';
import { api, errorMessage } from '../lib/api';
import { useApi } from '../lib/useApi';
import { timeAgo } from '../lib/format';
import type { Notification } from '../lib/types';

const NAV = [
  { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/app/create', label: 'Create Short Link', icon: PlusCircle },
  { to: '/app/links', label: 'All Links', icon: Link2 },
  { to: '/app/qr', label: 'QR Codes', icon: QrCode },
  { to: '/app/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/app/campaigns', label: 'Campaigns', icon: Megaphone },
  { to: '/app/domains', label: 'Custom Domains', icon: Globe },
  { to: '/app/folders', label: 'Folders', icon: FolderOpen },
  { to: '/app/api', label: 'API Management', icon: KeyRound },
  { to: '/app/settings', label: 'Settings', icon: Settings },
  { to: '/app/billing', label: 'Billing', icon: CreditCard },
];

const planTone = { FREE: 'gray', PRO: 'brand', BUSINESS: 'blue' } as const;

export async function logout() {
  try {
    await api.post('/auth/logout');
  } catch {
    /* ignore */
  }
  useAuth.getState().clear();
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { user, plan } = useAuth();
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center px-4"><Link to="/app" onClick={onNavigate}><Logo /></Link></div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-2">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} onClick={onNavigate}
            className={({ isActive }) => cn('group flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13px] font-medium transition', isActive ? 'bg-zinc-200/70 text-zinc-900 dark:bg-white/[0.07] dark:text-white' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/[0.04] dark:hover:text-zinc-100')}>
            {({ isActive }) => (<><Icon className={cn('h-4 w-4', isActive ? 'text-brand-600 dark:text-brand-400' : 'opacity-70 group-hover:opacity-100')} />{label}</>)}
          </NavLink>
        ))}
        {user?.role === 'ADMIN' && (
          <>
            <div className="px-2.5 pt-4 pb-1 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">Platform</div>
            <NavLink to="/admin" onClick={onNavigate} className="flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13px] font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.04]">
              <Shield className="h-4 w-4 opacity-70" /> Admin panel
            </NavLink>
          </>
        )}
      </nav>
      <div className="border-t border-zinc-200 p-3 dark:border-white/[0.06]">
        <Link to="/app/billing" onClick={onNavigate} className="flex items-center justify-between rounded-lg px-2 py-1.5 text-xs hover:bg-zinc-100 dark:hover:bg-white/[0.04]">
          <span className="muted">Current plan</span><Badge tone={planTone[plan]}>{plan}</Badge>
        </Link>
      </div>
    </div>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const { data, reload } = useApi<{ items: Notification[]; unread: number }>('/notifications');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setInterval(reload, 60_000);
    const onDoc = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => {
      clearInterval(t);
      document.removeEventListener('mousedown', onDoc);
    };
  }, [reload]);
  return (
    <div className="relative" ref={ref}>
      <Button variant="ghost" size="icon" onClick={() => setOpen((o) => !o)} aria-label="Notifications">
        <Bell className="h-4 w-4" />
        {!!data?.unread && <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-brand-500 ring-2 ring-white dark:ring-ink-950" />}
      </Button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl animate-scale-in dark:border-white/10 dark:bg-ink-850">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2.5 dark:border-white/[0.06]">
            <span className="text-sm font-semibold">Notifications</span>
            {!!data?.unread && <button className="text-xs text-brand-600 hover:underline dark:text-brand-300" onClick={async () => { await api.post('/notifications/read-all'); reload(); }}>Mark all read</button>}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {!data?.items.length ? <p className="px-4 py-8 text-center text-sm muted">You're all caught up.</p> : data.items.map((n) => (
              <div key={n.id} className={cn('border-b border-zinc-100 px-4 py-3 last:border-0 dark:border-white/[0.04]', !n.readAt && 'bg-brand-50/50 dark:bg-brand-500/[0.05]')}>
                <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{n.title}</span><span className="shrink-0 text-[11px] muted">{timeAgo(n.createdAt)}</span></div>
                <p className="mt-0.5 text-xs muted">{n.body}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  if (!user) return null;
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-lg py-1 pr-1.5 pl-1 hover:bg-zinc-100 dark:hover:bg-white/[0.06]">
        {user.avatarUrl ? <img src={user.avatarUrl} className="h-7 w-7 rounded-full" alt="" referrerPolicy="no-referrer" /> : (
          <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-cyan-500 text-xs font-semibold text-white">{user.name.slice(0, 1).toUpperCase()}</span>
        )}
        <span className="hidden max-w-32 truncate text-sm font-medium sm:block">{user.name}</span>
        <ChevronDown className="h-3.5 w-3.5 muted" />
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-60 overflow-hidden rounded-xl border border-zinc-200 bg-white py-1 shadow-xl animate-scale-in dark:border-white/10 dark:bg-ink-850">
          <div className="px-3.5 py-2.5"><div className="truncate text-sm font-medium">{user.name}</div><div className="truncate text-xs muted">{user.email}</div></div>
          <div className="my-1 h-px bg-zinc-200 dark:bg-white/[0.06]" />
          <button className="flex w-full items-center gap-2 px-3.5 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-white/[0.05]" onClick={() => { setOpen(false); nav('/app/settings'); }}><Settings className="h-4 w-4 muted" /> Settings</button>
          <button className="flex w-full items-center gap-2 px-3.5 py-2 text-sm text-red-600 hover:bg-zinc-100 dark:text-red-400 dark:hover:bg-white/[0.05]" onClick={async () => { await logout(); nav('/login'); }}><LogOut className="h-4 w-4" /> Log out</button>
        </div>
      )}
    </div>
  );
}

export function TopbarActions() {
  const { theme, toggle } = useTheme();
  return (
    <div className="flex items-center gap-1">
      <Button variant="ghost" size="icon" onClick={toggle} aria-label="Toggle theme">{theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</Button>
      <Notifications />
      <UserMenu />
    </div>
  );
}

function VerifyBanner() {
  const user = useAuth((s) => s.user);
  const [sending, setSending] = useState(false);
  if (!user || user.emailVerified) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
      <MailWarning className="h-4 w-4" /> Verify <strong>{user.email}</strong> to start creating links.
      <button className="font-semibold underline underline-offset-2 disabled:opacity-50" disabled={sending} onClick={async () => {
        setSending(true);
        try {
          await api.post('/auth/resend-verification');
          toast.success('Verification email sent');
        } catch (e) {
          toast.error(errorMessage(e));
        } finally {
          setSending(false);
        }
      }}>Resend email</button>
    </div>
  );
}

export function AppLayout() {
  const [mobile, setMobile] = useState(false);
  const loc = useLocation();
  useEffect(() => setMobile(false), [loc.pathname]);
  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-zinc-200 bg-zinc-50/80 backdrop-blur lg:block dark:border-white/[0.06] dark:bg-ink-950/80"><Sidebar /></aside>
      {mobile && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50 animate-fade-in" onClick={() => setMobile(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 bg-white shadow-2xl animate-slide-up dark:bg-ink-900">
            <button className="absolute top-3.5 right-3 rounded-md p-1 muted" onClick={() => setMobile(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
            <Sidebar onNavigate={() => setMobile(false)} />
          </aside>
        </div>
      )}
      <div className="lg:pl-60">
        <VerifyBanner />
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-zinc-200 bg-zinc-50/80 px-4 backdrop-blur-md sm:px-6 dark:border-white/[0.06] dark:bg-ink-950/70">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></Button>
            <Link to="/app/create" className="hidden sm:block"><Button size="sm" icon={<PlusCircle className="h-4 w-4" />}>New link</Button></Link>
          </div>
          <TopbarActions />
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8" key={loc.pathname}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
