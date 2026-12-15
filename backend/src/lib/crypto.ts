import crypto from 'node:crypto';
import { env } from '../config/env';

export const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

/** Keyed hash used for IPs in audit logs / abuse reports (never store raw IPs). */
export const hashIp = (ip: string | undefined) =>
  ip ? crypto.createHmac('sha256', env.ANALYTICS_SALT_SECRET).update(`ip:${ip}`).digest('hex').slice(0, 32) : null;

/**
 * Daily-rotating visitor hash for "estimated unique visitors".
 * The salt changes every UTC day and is derived from a server secret, so hashes
 * cannot be linked across days and the raw IP is never persisted.
 */
export function dailyVisitorHash(ip: string, userAgent: string, linkId: string, day = new Date()) {
  const dayKey = day.toISOString().slice(0, 10);
  const salt = crypto.createHmac('sha256', env.ANALYTICS_SALT_SECRET).update(dayKey).digest();
  return crypto.createHmac('sha256', salt).update(`${ip}|${userAgent}|${linkId}`).digest('hex').slice(0, 40);
}

export const timingSafeEqualHex = (a: string, b: string) => {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
};

const ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Unbiased random short code from an unambiguous alphabet. */
export function randomCode(length = 7) {
  const out: string[] = [];
  while (out.length < length) {
    const bytes = crypto.randomBytes(length * 2);
    for (const b of bytes) {
      if (b < 256 - (256 % ALPHABET.length)) out.push(ALPHABET[b % ALPHABET.length]);
      if (out.length === length) break;
    }
  }
  return out.join('');
}
