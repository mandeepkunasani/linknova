import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { BarChart3, QrCode, ShieldCheck } from 'lucide-react';
import { Logo } from '../components/Logo';

export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.05fr]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Link to="/"><Logo /></Link>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10 animate-slide-up">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-2 text-sm muted">{subtitle}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-6 text-center text-sm muted">{footer}</div>}
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-ink-950 lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(900px_500px_at_70%_10%,rgba(99,102,241,0.35),transparent_60%),radial-gradient(700px_400px_at_10%_90%,rgba(34,211,238,0.18),transparent_60%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.035)_1px,transparent_1px)] bg-[size:48px_48px]" />
        <div className="relative flex h-full flex-col justify-center px-16 text-white">
          <p className="text-sm font-medium text-brand-300">Link management, done properly</p>
          <h2 className="mt-3 max-w-md text-4xl leading-tight font-semibold tracking-tight">Short links your audience trusts. Analytics you can act on.</h2>
          <div className="mt-10 space-y-5">
            {[
              [BarChart3, 'Real-time analytics', 'Clicks, estimated uniques, geography, devices and referrers — without invasive fingerprinting.'],
              [QrCode, 'Branded QR codes', 'Custom colours and logos, PNG & SVG, with scans tracked separately.'],
              [ShieldCheck, 'Built-in safety', 'Destination checks, abuse reporting and moderation keep your domain clean.'],
            ].map(([Icon, t, d]) => {
              const I = Icon as typeof BarChart3;
              return (
                <div key={t as string} className="flex gap-4">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white/[0.06] ring-1 ring-white/10"><I className="h-5 w-5 text-brand-300" /></div>
                  <div><div className="font-medium">{t as string}</div><div className="mt-0.5 text-sm text-zinc-400">{d as string}</div></div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
