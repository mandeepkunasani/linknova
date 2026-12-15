import { badRequest } from '../lib/errors';

export const RESERVED_ALIASES = new Set([
  'api', 'admin', 'app', 'dashboard', 'login', 'logout', 'signup', 'register', 'auth', 'oauth', 'settings', 'billing',
  'health', 'healthz', 'status', 'uploads', 'static', 'assets', 'public', 'docs', 'help', 'support', 'about', 'privacy',
  'terms', 'report', 'abuse', 'unlock', 'favicon.ico', 'robots.txt', 'sitemap.xml', 'www', 'mail', 'linknova', 'qr', 'r',
]);

const ALIAS_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9_-]{1,48}[a-zA-Z0-9])$/;

export function validateCustomAlias(alias: string): string {
  const a = alias.trim();
  if (!ALIAS_RE.test(a)) throw badRequest('Alias must be 3–50 characters: letters, numbers, "-" or "_", and must start and end with a letter or number');
  if (RESERVED_ALIASES.has(a.toLowerCase())) throw badRequest(`"${a}" is reserved`);
  return a;
}
