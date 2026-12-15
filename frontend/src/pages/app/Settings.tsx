import { useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Laptop, Moon, ShieldCheck, Sun, Smartphone } from 'lucide-react';
import { Badge, Button, Card, CardHeader, Field, Input, Skeleton, cn } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { fmtDateTime, timeAgo } from '../../lib/format';
import { useAuth } from '../../store/auth';
import { useTheme } from '../../store/theme';

interface Session { id: string; userAgent: string | null; createdAt: string; lastUsedAt: string; expiresAt: string; current: boolean }

export default function Settings() {
  const { user, setSession } = useAuth();
  const { theme, set: setTheme } = useTheme();
  const nav = useNavigate();
  const [name, setName] = useState(user?.name ?? '');
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [saving, setSaving] = useState<string | null>(null);
  const sessions = useApi<{ sessions: Session[] }>('/auth/sessions');
  if (!user) return null;

  async function run(key: string, fn: () => Promise<void>) {
    setSaving(key);
    try {
      await fn();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="animate-slide-up"><h1 className="text-xl font-semibold">Settings</h1><p className="mt-1 text-sm muted">Profile, security and preferences.</p></div>
      <Card>
        <CardHeader title="Profile" />
        <div className="space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
            <Field label="Email" hint={user.emailVerified ? undefined : 'Not verified yet'}>
              <div className="flex items-center gap-2"><Input value={user.email} disabled />{user.emailVerified ? <Badge tone="green">verified</Badge> : <Button size="sm" variant="outline" loading={saving === 'verify'} onClick={() => run('verify', async () => { await api.post('/auth/resend-verification'); toast.success('Verification email sent'); })}>Resend</Button>}</div>
            </Field>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs muted">Sign-in methods: {[user.hasPassword && 'password', user.googleLinked && 'Google'].filter(Boolean).join(' · ') || '—'}</span>
            <Button loading={saving === 'profile'} disabled={!name.trim() || name === user.name} onClick={() => run('profile', async () => { const { data } = await api.patch('/auth/me', { name }); setSession(data); toast.success('Profile saved'); })}>Save</Button>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Password" description={user.hasPassword ? 'Changing your password signs out your other sessions.' : 'You sign in with Google. Set a password to also sign in with email.'} />
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          {user.hasPassword && <Field label="Current password"><Input type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>}
          <Field label="New password" hint="At least 8 characters, letters and numbers"><Input type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
          <div className="flex justify-end sm:col-span-2"><Button loading={saving === 'pw'} disabled={pw.newPassword.length < 8} onClick={() => run('pw', async () => { await api.post('/auth/change-password', pw); setPw({ currentPassword: '', newPassword: '' }); toast.success('Password updated'); })}>Update password</Button></div>
        </div>
      </Card>

      <Card>
        <CardHeader title={<span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 muted" /> Active sessions</span>} description="Refresh tokens rotate on every use; reusing an old token revokes the whole session family." action={<Button size="sm" variant="outline" loading={saving === 'all'} onClick={() => run('all', async () => { await api.post('/auth/logout-all'); useAuth.getState().clear(); nav('/login'); })}>Sign out everywhere</Button>} />
        {!sessions.data ? <Skeleton className="m-4 h-20" /> : (
          <div className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
            {sessions.data.sessions.map((s) => {
              const mobile = /Mobile|Android|iPhone/i.test(s.userAgent ?? '');
              const Icon = mobile ? Smartphone : Laptop;
              const browser = s.userAgent?.match(/(Edg|Chrome|Firefox|Safari)\/[\d.]+/)?.[1]?.replace('Edg', 'Edge') ?? 'Unknown browser';
              return (
                <div key={s.id} className="flex items-center gap-3 px-5 py-3">
                  <Icon className="h-5 w-5 muted" />
                  <div className="flex-1"><div className="text-sm font-medium">{browser}{s.current && <Badge tone="green" className="ml-2">this device</Badge>}</div><div className="text-xs muted">Signed in {fmtDateTime(s.createdAt)} · active {timeAgo(s.lastUsedAt)}</div></div>
                  {!s.current && <Button size="sm" variant="ghost" onClick={() => run('s' + s.id, async () => { await api.delete(`/auth/sessions/${s.id}`); sessions.reload(); toast.success('Session revoked'); })}>Revoke</Button>}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Appearance" />
        <div className="flex gap-3 p-5">
          {(['dark', 'light'] as const).map((t) => (
            <button key={t} onClick={() => setTheme(t)} className={cn('flex flex-1 items-center gap-3 rounded-xl border p-4 text-left transition', theme === t ? 'border-brand-500 ring-4 ring-brand-500/15' : 'border-zinc-200 dark:border-white/10')}>
              {t === 'dark' ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}<div><div className="text-sm font-medium capitalize">{t}</div><div className="text-xs muted">{t === 'dark' ? 'Easy on the eyes' : 'Crisp and bright'}</div></div>
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}
