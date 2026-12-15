export function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden>
        <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#818cf8" /><stop offset="1" stopColor="#22d3ee" /></linearGradient></defs>
        <rect width="32" height="32" rx="8" className="fill-zinc-900 dark:fill-white/[0.06]" />
        <path d="M13.5 18.5l5-5M12 15l-2 2a3.5 3.5 0 005 5l2-2M20 17l2-2a3.5 3.5 0 00-5-5l-2 2" stroke="url(#lg)" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      </svg>
      <span>Link<span className="bg-gradient-to-r from-brand-400 to-cyan-400 bg-clip-text text-transparent">Nova</span></span>
    </span>
  );
}
