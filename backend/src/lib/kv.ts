/**
 * Small key-value abstraction over Redis with an in-memory fallback.
 * Used for: redirect cache, rate limiting, and the click-event queue.
 * The in-memory fallback is for local development/tests only (single process).
 */
import Redis from 'ioredis';
import { env, isTest } from '../config/env';
import { logger } from './logger';

export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del(...keys: string[]): Promise<void>;
  /** Atomic set-if-absent. Returns true if the key was created. */
  setNx(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  incrWithTtl(key: string, ttlSeconds: number): Promise<number>;
  pushQueue(key: string, value: string): Promise<void>;
  popQueue(key: string, count: number): Promise<string[]>;
  queueLength(key: string): Promise<number>;
  ping(): Promise<boolean>;
  readonly kind: 'redis' | 'memory';
}

class MemoryKV implements KV {
  kind = 'memory' as const;
  private store = new Map<string, { v: string; exp?: number }>();
  private queues = new Map<string, string[]>();
  private live(key: string) {
    const e = this.store.get(key);
    if (!e) return undefined;
    if (e.exp && e.exp < Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return e;
  }
  async get(key: string) {
    return this.live(key)?.v ?? null;
  }
  async set(key: string, value: string, ttl?: number) {
    this.store.set(key, { v: value, exp: ttl ? Date.now() + ttl * 1000 : undefined });
  }
  async del(...keys: string[]) {
    keys.forEach((k) => this.store.delete(k));
  }
  async setNx(key: string, value: string, ttl: number) {
    if (this.live(key)) return false;
    this.store.set(key, { v: value, exp: Date.now() + ttl * 1000 });
    return true;
  }
  async incrWithTtl(key: string, ttl: number) {
    const e = this.live(key);
    const n = (e ? Number(e.v) : 0) + 1;
    this.store.set(key, { v: String(n), exp: e?.exp ?? Date.now() + ttl * 1000 });
    return n;
  }
  async pushQueue(key: string, value: string) {
    if (!this.queues.has(key)) this.queues.set(key, []);
    this.queues.get(key)!.push(value);
  }
  async popQueue(key: string, count: number) {
    const q = this.queues.get(key) ?? [];
    return q.splice(0, count);
  }
  async queueLength(key: string) {
    return this.queues.get(key)?.length ?? 0;
  }
  async ping() {
    return true;
  }
  clear() {
    this.store.clear();
    this.queues.clear();
  }
}

class RedisKV implements KV {
  kind = 'redis' as const;
  constructor(private r: Redis) {}
  async get(key: string) {
    return this.r.get(key);
  }
  async set(key: string, value: string, ttl?: number) {
    if (ttl) await this.r.set(key, value, 'EX', ttl);
    else await this.r.set(key, value);
  }
  async del(...keys: string[]) {
    if (keys.length) await this.r.del(...keys);
  }
  async setNx(key: string, value: string, ttl: number) {
    return (await this.r.set(key, value, 'EX', ttl, 'NX')) === 'OK';
  }
  async incrWithTtl(key: string, ttl: number) {
    const res = await this.r.multi().incr(key).expire(key, ttl, 'NX').exec();
    return Number(res?.[0]?.[1] ?? 0);
  }
  async pushQueue(key: string, value: string) {
    await this.r.rpush(key, value);
  }
  async popQueue(key: string, count: number) {
    const res = await this.r.lpop(key, count);
    return res ?? [];
  }
  async queueLength(key: string) {
    return this.r.llen(key);
  }
  async ping() {
    try {
      return (await this.r.ping()) === 'PONG';
    } catch {
      return false;
    }
  }
  disconnect() {
    this.r.disconnect();
  }
}

function create(): KV {
  if (env.REDIS_URL && !(isTest && process.env.TEST_USE_MEMORY_KV === '1')) {
    const r = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2, enableOfflineQueue: true, lazyConnect: false });
    let last = 0;
    r.on('error', (e) => {
      if (Date.now() - last > 30_000) logger.warn('redis error', { error: e.message });
      last = Date.now();
    });
    return new RedisKV(r);
  }
  if (!isTest) logger.warn('REDIS_URL not set — using in-memory cache/queue (development only)');
  return new MemoryKV();
}

export const kv = create();
export const closeKv = () => (kv instanceof RedisKV ? kv.disconnect() : undefined);
