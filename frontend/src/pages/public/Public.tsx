import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowRight, BarChart3, CheckCircle2, Globe, KeyRound, Link2, Megaphone, QrCode, ShieldCheck, Zap } from 'lucide-react';
import { Logo } from '../../components/Logo';
import { Button, Card, Field, Input, Select, Textarea } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../store/auth';
import { useTheme } from '../../store/theme';
import { Moon, Sun } from 'lucide-react';

function PublicNav() {
  const authed = useAuth((s) => s.status === 'authed');
  const { theme, toggle } = useTheme();
  return (
    <header className="sticky top-0 z-20 border-b border-zinc-200/70 bg-white/70 backdrop-blur-md dark:border-white/[0.06] dark:bg-ink-950/70">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <Link to="/"><Logo /></Link>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={toggle} aria-label="Toggle theme">{theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</Button>
          {authed ? <Link to="/app"><Button>Dashboard</Button></Link> : <><Link to="/login"><Button variant="ghost">Log in</Button></Link><Link to="/signup"><Button>Get started</Button></Link></>}
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="border-t border-zinc-200 py-10 text-sm muted dark:border-white/[0.06]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5">
        <Logo />
        <div className="flex gap-5"><Link to="/privacy" className="hover:underline">Privacy & data</Link><Link to="/report" className="hover:underline">Report abuse</Link><Link to="/signup" className="hover:underline">Pricing</Link></div>
      </div>
    </footer>
  );
}

export function Landing() {
  const features = [
    [Link2, 'Smart short links', 'Random or custom aliases, scheduling, expiry, passwords, tags and folders.'],
    [BarChart3, 'Honest analytics', 'Clicks vs. estimated uniques, geography, devices, referrers and hourly patterns.'],
    [QrCode, 'Branded QR codes', 'Your colours and logo, PNG or SVG, with scans tracked on their own.'],
    [Megaphone, 'Campaigns', 'Automatic UTM tagging, side-by-side comparisons and conversion events.'],
    [Globe, 'Custom domains', 'go.yourbrand.com with DNS verification and clear setup steps.'],
    [KeyRound, 'Developer API', 'Scoped, hashed API keys with usage history and rate limits.'],
  ] as const;
  return (
    <div className="min-h-screen">
      <PublicNav />
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(900px_420px_at_50%_-80px,rgba(99,102,241,0.28),transparent_70%)]" />
        <div className="mx-auto max-w-6xl px-5 pt-20 pb-16 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700 dark:border-brand-500/20 dark:bg-brand-500/10 dark:text-brand-300"><Zap className="h-3.5 w-3.5" /> Redirects served from cache in milliseconds</span>
          <h1 className="mx-auto mt-6 max-w-3xl text-4xl leading-[1.1] font-semibold tracking-tight sm:text-6xl">Every link, <span className="bg-gradient-to-r from-brand-500 to-cyan-400 bg-clip-text text-transparent">branded, tracked</span> and safe.</h1>
          <p className="mx-auto mt-5 max-w-xl text-lg muted">LinkNova is the link management platform for teams who care about their audience: short links, QR codes, campaigns and analytics without invasive tracking.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3"><Link to="/signup"><Button size="lg">Start free <ArrowRight className="h-4 w-4" /></Button></Link><Link to="/login"><Button size="lg" variant="outline">Log in</Button></Link></div>
          <Card className="mx-auto mt-14 max-w-2xl p-4 text-left">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1 truncate rounded-lg bg-zinc-100 px-3 py-2.5 mono text-zinc-500 dark:bg-white/[0.04]">https://example.com/products/category/electronics/smartphones</div>
              <ArrowRight className="mx-auto h-4 w-4 rotate-90 muted sm:rotate-0" />
              <div className="rounded-lg bg-brand-50 px-3 py-2.5 mono font-medium text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">linknova.com/my-product</div>
            </div>
          </Card>
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-5 py-16">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(([Icon, t, d]) => (
            <Card key={t} className="p-6 transition hover:-translate-y-0.5 hover:shadow-lg">
              <div className="grid h-10 w-10 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300"><Icon className="h-5 w-5" /></div>
              <h3 className="mt-4 font-semibold">{t}</h3><p className="mt-1 text-sm muted">{d}</p>
            </Card>
          ))}
        </div>
        <Card className="mt-10 flex flex-col items-start gap-4 p-8 sm:flex-row sm:items-center">
          <ShieldCheck className="h-10 w-10 text-emerald-500" />
          <div className="flex-1"><h3 className="text-lg font-semibold">Safety built into every redirect</h3><p className="mt-1 text-sm muted">Unsafe protocols and private-network targets are blocked, risky destinations get a warning page, and anyone can report abuse to our moderators.</p></div>
          <Link to="/privacy"><Button variant="outline">How we handle data</Button></Link>
        </Card>
      </section>
      <Footer />
    </div>
  );
}

export function Privacy() {
  return (
    <div className="min-h-screen"><PublicNav />
      <article className="mx-auto max-w-3xl space-y-6 px-5 py-14 text-[15px] leading-relaxed">
        <h1 className="text-3xl font-semibold tracking-tight">Privacy & analytics data</h1>
        <p className="muted">This page explains exactly what LinkNova records when someone follows a short link, so link owners can disclose it to their audiences.</p>
        <section><h2 className="text-lg font-semibold">What we record per click</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 muted">
            <li>Time of the click and which link (and QR code, if scanned) was used.</li>
            <li>Device type, browser and operating system, parsed from the User-Agent header.</li>
            <li>The referring website's domain (not the full referring URL), grouped into sources like Google or Instagram.</li>
            <li>Country, region and city <em>only</em> when our hosting/CDN provides them as request headers. We do not run our own IP geolocation.</li>
          </ul></section>
        <section><h2 className="text-lg font-semibold">What we don't record</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 muted">
            <li>We never store visitors' IP addresses.</li>
            <li>We set no tracking cookies on visitors and use no browser fingerprinting (canvas, fonts, etc.).</li>
            <li>We don't build cross-link or cross-site visitor profiles.</li>
          </ul></section>
        <section><h2 className="text-lg font-semibold">"Unique visitors" is an estimate</h2>
          <p className="mt-2 muted">To estimate uniques we compute a one-way hash of the IP address, User-Agent and link, keyed with a secret salt that changes every day. The hash can't be reversed or linked across days. As a result, the same person visiting on two days or two devices counts twice, and people sharing a network and browser may count once. Raw clicks are always shown separately.</p></section>
        <section><h2 className="text-lg font-semibold">Bots</h2><p className="mt-2 muted">Known crawlers and link-preview bots (Slack, WhatsApp, Facebook, etc.) are stored for transparency but excluded from click counts.</p></section>
        <section><h2 className="text-lg font-semibold">Conversion tracking</h2><p className="mt-2 muted">If a link owner enables conversion tracking on a campaign, an opaque click ID (<code className="mono">lnk_cid</code>) is added to the destination URL so the owner's website can report a conversion for that click.</p></section>
        <section><h2 className="text-lg font-semibold">Account data</h2><p className="mt-2 muted">For account holders we store name, email, a bcrypt password hash (or Google account ID), session records and an audit log of security events. IPs in audit logs are stored only as keyed hashes.</p></section>
      </article><Footer /></div>
  );
}

export function ReportAbuse() {
  const [params] = useSearchParams();
  const [f, setF] = useState({ url: params.get('url') ?? '', reason: 'phishing', details: '', email: '' });
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setState('sending');
    setError(null);
    try {
      await api.post('/public/report', f);
      setState('done');
    } catch (err) {
      setError(errorMessage(err));
      setState('idle');
    }
  }
  return (
    <div className="min-h-screen"><PublicNav />
      <div className="mx-auto max-w-lg px-5 py-14">
        <h1 className="text-2xl font-semibold">Report a link</h1>
        <p className="mt-2 text-sm muted">Seen a LinkNova link used for phishing, malware, spam or scams? Tell us and our moderators will review it.</p>
        <Card className="mt-6 p-6">
          {state === 'done' ? <div className="flex flex-col items-center gap-3 py-6 text-center"><CheckCircle2 className="h-10 w-10 text-emerald-500" /><p className="font-medium">Thanks — your report was received.</p><p className="text-sm muted">Links with several reports show a warning page while they're reviewed.</p></div> : (
            <form onSubmit={submit} className="space-y-4">
              <Field label="Short link"><Input required value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://lnk.example/abc123" /></Field>
              <Field label="Reason"><Select value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>{['phishing', 'malware', 'spam', 'scam', 'impersonation', 'illegal', 'other'].map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}</Select></Field>
              <Field label="Details (optional)"><Textarea rows={3} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} maxLength={2000} /></Field>
              <Field label="Your email (optional)" hint="Only used if we need more information."><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
              {error && <p className="text-sm text-red-500">{error}</p>}
              <Button type="submit" className="w-full" loading={state === 'sending'}>Submit report</Button>
            </form>
          )}
        </Card>
      </div><Footer /></div>
  );
}

export function NotFound() {
  return (
    <div className="grid min-h-screen place-items-center px-6 text-center">
      <div><p className="text-sm font-semibold text-brand-500">404</p><h1 className="mt-2 text-2xl font-semibold">Page not found</h1><p className="mt-2 muted">The page you're looking for doesn't exist.</p><Link to="/" className="mt-6 inline-block"><Button>Go home</Button></Link></div>
    </div>
  );
}
