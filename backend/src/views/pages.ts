import { escapeHtml } from '../lib/mailer';
import { env } from '../config/env';

const base = (title: string, inner: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)} · LinkNova</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Inter,ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:radial-gradient(1200px 600px at 50% -10%,#312e81 0%,#0b0b12 55%);color:#e5e7eb;padding:24px}
.card{width:100%;max-width:440px;background:rgba(17,17,27,.85);border:1px solid rgba(255,255,255,.08);border-radius:18px;padding:32px;box-shadow:0 20px 60px rgba(0,0,0,.45)}
.logo{display:flex;align-items:center;gap:8px;font-weight:700;color:#a5b4fc;margin-bottom:24px}.dot{width:10px;height:10px;border-radius:50%;background:linear-gradient(135deg,#818cf8,#22d3ee)}
h1{font-size:20px;margin:0 0 8px;color:#fff}p{margin:0 0 16px;line-height:1.55;color:#9ca3af;font-size:14px}
input{width:100%;padding:12px 14px;border-radius:10px;border:1px solid #374151;background:#0f0f17;color:#fff;font-size:15px;outline:none}input:focus{border-color:#818cf8}
.btn{display:inline-block;width:100%;text-align:center;margin-top:12px;padding:12px 16px;border-radius:10px;border:0;background:#6366f1;color:#fff;font-weight:600;font-size:15px;cursor:pointer;text-decoration:none}
.btn.secondary{background:transparent;border:1px solid #374151;color:#d1d5db}.err{color:#fca5a5;font-size:13px;margin-top:8px}
.dest{word-break:break-all;background:#0f0f17;border:1px solid #1f2937;border-radius:10px;padding:10px 12px;font-family:ui-monospace,monospace;font-size:13px;color:#c7d2fe;margin-bottom:12px}
.warn{border-color:#92400e;background:rgba(146,64,14,.15);color:#fcd34d}.foot{margin-top:20px;font-size:12px;color:#6b7280}.foot a{color:#9ca3af}
</style></head><body><main class="card"><div class="logo"><span class="dot"></span>LinkNova</div>${inner}
<div class="foot">Powered by LinkNova · <a href="${env.APP_URL}/report?url=__REPORT__">Report abuse</a> · <a href="${env.APP_URL}/privacy">Privacy</a></div></main></body></html>`;

const page = (title: string, inner: string, reportUrl = '') => base(title, inner).replace('__REPORT__', encodeURIComponent(reportUrl));

export const pages = {
  notFound: (url: string) => page('Link not found', `<h1>This link doesn't exist</h1><p>The short link you followed may have been mistyped or deleted.</p><a class="btn secondary" href="${env.APP_URL}">Go to LinkNova</a>`, url),
  expired: (url: string) => page('Link expired', `<h1>This link has expired</h1><p>The owner set this link to stop working after a certain date.</p><a class="btn secondary" href="${env.APP_URL}">Go to LinkNova</a>`, url),
  disabled: (url: string) => page('Link unavailable', `<h1>This link is unavailable</h1><p>The link has been disabled by its owner.</p>`, url),
  blocked: (url: string) => page('Link blocked', `<h1>This link has been blocked</h1><p>It was disabled by LinkNova's trust &amp; safety team for violating our policies.</p>`, url),
  scheduled: (url: string, at: string) =>
    page('Not active yet', `<h1>This link isn't active yet</h1><p>It becomes available on <strong>${escapeHtml(new Date(at).toUTCString())}</strong>.</p>`, url),
  password: (url: string, action: string, error?: string) =>
    page(
      'Protected link',
      `<h1>This link is password protected</h1><p>Enter the password to continue.</p>
<form method="post" action="${escapeHtml(action)}"><input type="password" name="password" autocomplete="current-password" placeholder="Password" required autofocus>
${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}<button class="btn" type="submit">Continue</button></form>`,
      url,
    ),
  warning: (url: string, destination: string, continueHref: string) =>
    page(
      'Check before you continue',
      `<h1>Check before you continue</h1><p>This link is under review because its destination has characteristics often seen in phishing or spam. Only continue if you trust it.</p>
<div class="dest warn">${escapeHtml(destination)}</div><a class="btn" href="${escapeHtml(continueHref)}" rel="noreferrer noopener">Continue anyway</a>
<a class="btn secondary" href="${env.APP_URL}">Go back to safety</a>`,
      url,
    ),
  unknownDomain: () => page('Unknown domain', `<h1>Domain not configured</h1><p>This domain is not connected to an active LinkNova account.</p>`),
};
