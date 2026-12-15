import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { kv } from '../src/lib/kv';
import type { Plan, Role } from '../src/generated/prisma/client';

export const app = createApp();
export const api = () => request(app);
export const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

export async function resetDb() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  (kv as unknown as { clear?: () => void }).clear?.();
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`);
}

let n = 0;
export async function makeUser(opts: { plan?: Plan; role?: Role; verified?: boolean; password?: string } = {}) {
  n++;
  const email = `user${n}_${Date.now()}@test.dev`;
  const password = opts.password ?? 'Passw0rd!';
  const user = await prisma.user.create({
    data: {
      email, name: `User ${n}`, role: opts.role ?? 'USER', emailVerified: opts.verified ?? true, passwordHash: await bcrypt.hash(password, 4),
      subscription: { create: { plan: opts.plan ?? 'FREE', currentPeriodEnd: opts.plan && opts.plan !== 'FREE' ? new Date(Date.now() + 30 * 86_400_000) : null } },
    },
  });
  const res = await api().post('/api/auth/login').send({ email, password });
  return { user, token: res.body.accessToken as string, email, password, cookie: res.headers['set-cookie'] as unknown as string[] };
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
