import { describe, expect, it } from 'vitest';
import { validateDestinationUrl, heuristicRisk, isPrivateIp } from '../src/services/url-safety.service';
import { validateCustomAlias } from '../src/services/alias.service';
import { toCsv, resolveRange } from '../src/services/analytics.service';
import { classifyReferrer } from '../src/services/click-queue.service';
import { randomCode, dailyVisitorHash } from '../src/lib/crypto';
import { contrastRatio } from '../src/services/qr.service';

describe('URL validation', () => {
  it('normalises bare domains to https', async () => {
    expect(await validateDestinationUrl('example.com/path?q=1')).toBe('https://example.com/path?q=1');
  });
  it.each([
    'javascript:alert(1)', 'data:text/html,<script>', 'file:///etc/passwd', 'ftp://example.com', 'http://localhost:3000', 'http://127.0.0.1/admin',
    'http://10.0.0.5', 'http://192.168.1.1', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/', 'http://[fd00::1]/', 'http://printer.local',
    'https://user:pass@example.com', 'http://intranet', 'http://localhost:4000/abc', 'https://exa mple.com',
  ])('rejects %s', async (u) => {
    await expect(validateDestinationUrl(u)).rejects.toThrow();
  });
  it('detects private IPs, including IPv4-mapped IPv6', () => {
    expect(isPrivateIp('172.16.3.4')).toBe(true);
    expect(isPrivateIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateIp('8.8.8.8')).toBe(false);
  });
});

describe('risk heuristics', () => {
  it('flags phishing-like URLs and leaves normal ones alone', () => {
    expect(heuristicRisk('https://example.com/blog').score).toBe(0);
    const r = heuristicRisk('http://secure-login-verify.example.xyz/wallet/unlock');
    expect(r.score).toBeGreaterThanOrEqual(3);
    expect(r.reasons.join(' ')).toMatch(/credential/);
  });
});

describe('aliases', () => {
  it('accepts valid and rejects reserved / malformed aliases', () => {
    expect(validateCustomAlias('my-product')).toBe('my-product');
    for (const bad of ['ab', 'admin', 'API', '-start', 'end-', 'has space', 'a/b', 'x'.repeat(51)]) expect(() => validateCustomAlias(bad)).toThrow();
  });
  it('generates unambiguous random codes', () => {
    const codes = new Set(Array.from({ length: 2000 }, () => randomCode(7)));
    expect(codes.size).toBe(2000);
    for (const c of codes) expect(c).toMatch(/^[a-km-zA-HJ-NP-Z2-9]{7}$/);
  });
});

describe('analytics helpers', () => {
  it('escapes CSV and neutralises formula injection', () => {
    expect(toCsv([['=HYPERLINK("x")', 'a,b', 'plain']])).toBe(`"'=HYPERLINK(""x"")","a,b",plain\n`);
  });
  it('clamps ranges to plan retention', () => {
    const r = resolveRange({ from: '2000-01-01' }, 30);
    expect(r.days).toBe(30);
  });
  it('classifies referrers', () => {
    expect(classifyReferrer('https://www.google.co.in/search').source).toBe('Google');
    expect(classifyReferrer('https://l.instagram.com/').source).toBe('Instagram');
    expect(classifyReferrer(undefined).source).toBe('Direct');
    expect(classifyReferrer('https://blog.example.org/x').source).toBe('Other');
  });
  it('visitor hashes rotate daily and differ per link', () => {
    const d1 = new Date('2026-01-01T10:00:00Z');
    const d2 = new Date('2026-01-02T10:00:00Z');
    expect(dailyVisitorHash('1.2.3.4', 'ua', 'l1', d1)).toBe(dailyVisitorHash('1.2.3.4', 'ua', 'l1', d1));
    expect(dailyVisitorHash('1.2.3.4', 'ua', 'l1', d1)).not.toBe(dailyVisitorHash('1.2.3.4', 'ua', 'l1', d2));
    expect(dailyVisitorHash('1.2.3.4', 'ua', 'l1', d1)).not.toBe(dailyVisitorHash('1.2.3.4', 'ua', 'l2', d1));
  });
  it('computes QR colour contrast', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrastRatio('#777777', '#888888')).toBeLessThan(3);
  });
});
