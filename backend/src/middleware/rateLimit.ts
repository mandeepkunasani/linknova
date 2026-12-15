import type { NextFunction, Request, Response } from 'express';
import { kv } from '../lib/kv';
import { tooMany } from '../lib/errors';

interface Options {
  name: string;
  windowSeconds: number;
  max: number | ((req: Request) => number);
  key?: (req: Request) => string;
}

/** Fixed-window rate limiter backed by Redis (or memory in dev). Fails open if the store is down. */
export function rateLimit(opts: Options) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const max = typeof opts.max === 'function' ? opts.max(req) : opts.max;
    const id = opts.key ? opts.key(req) : req.ip ?? 'unknown';
    const windowId = Math.floor(Date.now() / 1000 / opts.windowSeconds);
    let count = 0;
    try {
      count = await kv.incrWithTtl(`rl:${opts.name}:${id}:${windowId}`, opts.windowSeconds);
    } catch {
      return next();
    }
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - count)));
    if (count > max) {
      res.setHeader('Retry-After', String(opts.windowSeconds));
      throw tooMany();
    }
    next();
  };
}
