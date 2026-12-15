/**
 * Destination URL validation and risk assessment.
 *
 * - Only http/https destinations are accepted (no javascript:, data:, file:, etc.).
 * - Embedded credentials, private/loopback/link-local/metadata hosts and our own
 *   short domains are rejected (prevents SSRF-style abuse, internal-network links and redirect loops).
 * - The redirect engine only ever redirects to stored, validated URLs — never to a URL taken
 *   from the request — so there is no open redirect.
 * - Heuristics + optional Google Safe Browsing lookup produce a risk level.
 */
import net from 'node:net';
import axios from 'axios';
import { env, features, shortHost, apiHost, appHost } from '../config/env';
import { prisma } from '../lib/prisma';
import { badRequest, AppError } from '../lib/errors';
import { logger } from '../lib/logger';
import type { RiskLevel } from '../generated/prisma/client';

const MAX_URL_LENGTH = 2048;
const BLOCKED_HOST_SUFFIXES = ['.local', '.localhost', '.internal', '.intranet', '.lan', '.home.arpa', '.corp'];
const BLOCKED_HOSTS = new Set(['localhost', 'metadata.google.internal', 'metadata', 'instance-data']);
const SUSPICIOUS_TLDS = new Set(['zip', 'mov', 'tk', 'ml', 'ga', 'cf', 'gq', 'top', 'xyz', 'click', 'country', 'kim', 'work', 'rest', 'loan']);
const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'rb.gy', 'shorturl.at']);
const PHISHING_WORDS = ['login', 'signin', 'verify', 'account-update', 'secure-update', 'wallet', 'password', 'unlock', 'suspended', 'confirm-identity', 'banking'];

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === '::1' || l === '::') return true;
    if (l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80')) return true;
    const mapped = l.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return false;
  }
  return false;
}

/** Normalises and validates a destination URL. Throws 400 on anything unsafe. */
export async function validateDestinationUrl(input: string): Promise<string> {
  let raw = input.trim();
  if (!raw) throw badRequest('Destination URL is required');
  if (raw.length > MAX_URL_LENGTH) throw badRequest(`URL is too long (max ${MAX_URL_LENGTH} characters)`);
  if (/[\u0000-\u001f\u007f\s]/.test(raw)) throw badRequest('URL contains invalid characters');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw}`;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw badRequest('That does not look like a valid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw badRequest('Only http and https URLs are allowed');
  if (url.username || url.password) throw badRequest('URLs with embedded credentials are not allowed');

  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) throw badRequest('URL must include a host');
  const bareHost = host.replace(/^\[|\]$/g, '');
  if (net.isIP(bareHost)) {
    if (isPrivateIp(bareHost)) throw badRequest('Links to private or internal network addresses are not allowed');
  } else {
    if (BLOCKED_HOSTS.has(host) || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) throw badRequest('Links to internal hosts are not allowed');
    if (!host.includes('.')) throw badRequest('URL must use a fully-qualified domain name');
    if (/^\d+$/.test(host.replace(/\./g, ''))) throw badRequest('Invalid host');
  }

  // Prevent redirect loops / chaining through LinkNova itself.
  const hostWithPort = url.host.toLowerCase();
  if ([shortHost, apiHost].includes(hostWithPort) || [shortHost, apiHost].map((h) => h.split(':')[0]).includes(host)) {
    throw badRequest('You cannot shorten a LinkNova short link');
  }
  if (host !== appHost.split(':')[0]) {
    const ownDomain = await prisma.customDomain.findUnique({ where: { hostname: host }, select: { id: true } });
    if (ownDomain) throw badRequest('You cannot shorten a LinkNova short link');
  }
  return url.toString();
}

export interface RiskAssessment {
  level: RiskLevel;
  reasons: string[];
  reputationChecked: boolean;
}

export function heuristicRisk(urlStr: string): { score: number; reasons: string[] } {
  const url = new URL(urlStr);
  const host = url.hostname.toLowerCase();
  const reasons: string[] = [];
  let score = 0;
  if (net.isIP(host.replace(/^\[|\]$/g, ''))) (score += 3), reasons.push('Destination uses a raw IP address');
  if (host.split('.').some((p) => p.startsWith('xn--'))) (score += 2), reasons.push('Internationalised (punycode) domain');
  const tld = host.split('.').pop() ?? '';
  if (SUSPICIOUS_TLDS.has(tld)) (score += 1), reasons.push(`Top-level domain ".${tld}" is frequently abused`);
  if (host.split('.').length > 5) (score += 1), reasons.push('Unusually deep subdomain nesting');
  if ((host.match(/-/g) ?? []).length >= 4) (score += 1), reasons.push('Many hyphens in hostname');
  if (SHORTENERS.has(host)) (score += 2), reasons.push('Destination is another URL shortener (redirect chaining)');
  const lowered = (url.pathname + url.search + host).toLowerCase();
  const hits = PHISHING_WORDS.filter((w) => lowered.includes(w));
  if (hits.length) (score += Math.min(2, hits.length)), reasons.push(`Contains credential-related keywords: ${hits.join(', ')}`);
  if (url.protocol === 'http:') (score += 1), reasons.push('Destination is not using HTTPS');
  if (urlStr.length > 1000) (score += 1), reasons.push('Extremely long URL');
  if (/@/.test(url.pathname)) (score += 1), reasons.push('"@" character in path');
  return { score, reasons };
}

async function safeBrowsingLookup(url: string): Promise<string[] | null> {
  if (!features.safeBrowsing) return null;
  try {
    const res = await axios.post(
      `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${env.SAFE_BROWSING_API_KEY}`,
      {
        client: { clientId: 'linknova', clientVersion: '1.0.0' },
        threatInfo: {
          threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION'],
          platformTypes: ['ANY_PLATFORM'],
          threatEntryTypes: ['URL'],
          threatEntries: [{ url }],
        },
      },
      { timeout: 3000 },
    );
    const matches = (res.data?.matches ?? []) as { threatType: string }[];
    return matches.map((m) => m.threatType);
  } catch (e) {
    logger.warn('safe browsing lookup failed', { error: (e as Error).message });
    return null;
  }
}

export async function assessUrlRisk(url: string): Promise<RiskAssessment> {
  const { score, reasons } = heuristicRisk(url);
  const threats = await safeBrowsingLookup(url);
  if (threats && threats.length) {
    return { level: 'HIGH', reasons: [...reasons, `Flagged by URL reputation service: ${threats.join(', ')}`], reputationChecked: true };
  }
  const level: RiskLevel = score >= 5 ? 'HIGH' : score >= 3 ? 'MEDIUM' : score >= 1 ? 'LOW' : 'SAFE';
  return { level, reasons, reputationChecked: threats !== null };
}

/** Validates + assesses. HIGH risk destinations are refused outright. */
export async function checkDestination(input: string) {
  const url = await validateDestinationUrl(input);
  const risk = await assessUrlRisk(url);
  if (risk.level === 'HIGH') {
    throw new AppError(422, 'UNSAFE_URL', 'This destination looks unsafe and cannot be shortened', { reasons: risk.reasons });
  }
  return { url, risk };
}
