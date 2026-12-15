import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { CheckCircle2, MailCheck, XCircle } from 'lucide-react';
import { AuthLayout } from '../../layouts/AuthLayout';
import { Button, Field, Input, Spinner } from '../../components/ui';
import { API_URL, api, errorMessage, refreshAccessToken } from '../../lib/api';
import { useAuth } from '../../store/auth';

function GoogleButton() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    api.get('/auth/providers').then((r) => setEnabled(r.data.google)).catch(() => setEnabled(false));
  }, []);
  return (
    <>
      <Button type="button" variant="outline" size="lg" className="w-full" disabled={!enabled} title={enabled === false ? 'Google sign-in is not configured on this server' : undefined}
        onClick={() => (window.location.href = `${API_URL}/api/auth/google`)}
        icon={<svg viewBox="0 0 24 24" className="h-4 w-4"><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.8-5.5 3.8-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.2 14.6 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z" /></svg>}>
        Continue with Google
      </Button>
      {enabled === false && <p className="mt-2 text-center text-[11px] muted">Google sign-in isn't configured on this server.</p>}
      <div className="my-6 flex items-center gap-3 text-xs muted"><div className="h-px flex-1 bg-zinc-200 dark:bg-white/10" />or<div className="h-px flex-1 bg-zinc-200 dark:bg-white/10" /></div>
    </>
  );
}

export function LoginPage() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const setSession = useAuth((s) => s.setSession);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(params.get('error'));
  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.post('/auth/login', { email, password });
      setSession(data);
      nav(params.get('next') ?? (data.user.role === 'ADMIN' ? '/app' : '/app'));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }
  return (
    <AuthLayout title="Welcome back" subtitle="Log in to manage your links and analytics." footer={<>New to LinkNova? <Link to="/signup" className="font-medium text-brand-600 hover:underline dark:text-brand-300">Create an account</Link></>}>
      <GoogleButton />
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email"><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" /></Field>
        <Field label={<span className="flex justify-between">Password <Link to="/forgot-password" className="font-normal text-brand-600 hover:underline dark:text-brand-300">Forgot?</Link></span>}>
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-400">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={loading}>Log in</Button>
      </form>
    </AuthLayout>
  );
}

export function SignupPage() {
  const nav = useNavigate();
  const setSession = useAuth((s) => s.setSession);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const strong = form.password.length >= 8 && /[A-Za-z]/.test(form.password) && /\d/.test(form.password);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.post('/auth/signup', form);
      setSession(data);
      toast.success('Account created — check your inbox to verify your email');
      nav('/app');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }
  return (
    <AuthLayout title="Create your account" subtitle="Free forever for small projects. No credit card required." footer={<>Already have an account? <Link to="/login" className="font-medium text-brand-600 hover:underline dark:text-brand-300">Log in</Link></>}>
      <GoogleButton />
      <form onSubmit={submit} className="space-y-4">
        <Field label="Full name"><Input required autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Work email"><Input type="email" required autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Password" hint={form.password && !strong ? 'Use at least 8 characters with letters and numbers' : 'At least 8 characters, letters and numbers'}>
          <Input type="password" required autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-400">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={loading} disabled={!strong}>Create account</Button>
        <p className="text-center text-[11px] muted">By signing up you agree to our acceptable-use policy. See how we handle data in our <Link to="/privacy" className="underline">privacy notice</Link>.</p>
      </form>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post('/auth/forgot-password', { email });
      setSent(true);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }
  return (
    <AuthLayout title="Reset your password" subtitle="We'll email you a secure link that expires in one hour." footer={<Link to="/login" className="font-medium text-brand-600 hover:underline dark:text-brand-300">Back to log in</Link>}>
      {sent ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
          <MailCheck className="mb-2 h-5 w-5" /> If an account exists for <strong>{email}</strong>, a reset link is on its way.
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Button type="submit" size="lg" className="w-full" loading={loading}>Send reset link</Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(params.get('token') ? null : 'This reset link is missing its token.');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await api.post('/auth/reset-password', { token: params.get('token'), password });
      toast.success('Password updated — please log in');
      nav('/login');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }
  return (
    <AuthLayout title="Choose a new password" subtitle="All your other sessions will be signed out.">
      <form onSubmit={submit} className="space-y-4">
        <Field label="New password" hint="At least 8 characters, letters and numbers"><Input type="password" required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-400">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={loading}>Update password</Button>
      </form>
    </AuthLayout>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [msg, setMsg] = useState('');
  const authed = useAuth((s) => s.status === 'authed');
  useEffect(() => {
    const token = params.get('token');
    if (!token) {
      setState('error');
      setMsg('This verification link is missing its token.');
      return;
    }
    api.post('/auth/verify-email', { token })
      .then(async () => {
        setState('ok');
        await refreshAccessToken(); // refresh profile so the banner disappears
      })
      .catch((e) => {
        setState('error');
        setMsg(errorMessage(e));
      });
  }, [params]);
  return (
    <AuthLayout title="Email verification">
      <div className="card flex flex-col items-center gap-3 p-8 text-center">
        {state === 'loading' && <><Spinner /><p className="text-sm muted">Verifying…</p></>}
        {state === 'ok' && <><CheckCircle2 className="h-10 w-10 text-emerald-500" /><p className="font-medium">Your email is verified.</p><Link to={authed ? '/app' : '/login'}><Button>{authed ? 'Go to dashboard' : 'Log in'}</Button></Link></>}
        {state === 'error' && <><XCircle className="h-10 w-10 text-red-500" /><p className="text-sm">{msg}</p><Link to="/app/settings"><Button variant="outline">Request a new link</Button></Link></>}
      </div>
    </AuthLayout>
  );
}

/** Landing point after Google OAuth: the refresh cookie is set, exchange it for an access token. */
export function AuthCallbackPage() {
  const nav = useNavigate();
  useEffect(() => {
    refreshAccessToken().then((t) => nav(t ? '/app' : '/login?error=Sign-in%20failed', { replace: true }));
  }, [nav]);
  return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
}
