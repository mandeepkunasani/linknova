import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma, type Tx } from '../lib/prisma';
import { randomCode } from '../lib/crypto';
import { AppError, badRequest, conflict, notFound, planLimit } from '../lib/errors';
import type { AuthUser } from '../middleware/auth';
import { Prisma, type ShortLink, type CustomDomain } from '../generated/prisma/client';
import { validateCustomAlias } from './alias.service';
import { checkDestination } from './url-safety.service';
import { invalidateLink } from './link-cache.service';
import { notify } from './notification.service';

const dateish = z
  .union([z.string().datetime({ offset: true }), z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/), z.null()])
  .optional()
  .transform((v) => (v === undefined ? undefined : v === null ? null : new Date(v)));

export const createLinkSchema = z.object({
  url: z.string().min(1, 'Destination URL is required').max(2048),
  alias: z.string().max(50).optional().or(z.literal('').transform(() => undefined)),
  title: z.string().max(200).optional(),
  description: z.string().max(1000).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(20).optional(),
  campaignName: z.string().trim().max(100).optional().or(z.literal('').transform(() => undefined)),
  folderId: z.string().optional().nullable(),
  domainId: z.string().optional().nullable(),
  expiresAt: dateish,
  activatesAt: dateish,
  password: z.string().min(4, 'Password must be at least 4 characters').max(100).optional().or(z.literal('').transform(() => undefined)),
  redirectType: z.union([z.literal(301), z.literal(302)]).optional(),
});
export type CreateLinkInput = z.infer<typeof createLinkSchema>;

export const updateLinkSchema = createLinkSchema
  .omit({ alias: true, domainId: true, url: true, password: true })
  .partial()
  .extend({
    url: z.string().min(1).max(2048).optional(),
    isActive: z.boolean().optional(),
    password: z.string().min(4).max(100).nullable().optional(),
  });
export type UpdateLinkInput = z.infer<typeof updateLinkSchema>;

type LinkWithDomain = ShortLink & { domain?: Pick<CustomDomain, 'hostname'> | null };

export function shortUrl(link: { code: string; domain?: { hostname: string } | null }) {
  return link.domain ? `https://${link.domain.hostname}/${link.code}` : `${env.SHORT_BASE_URL.replace(/\/$/, '')}/${link.code}`;
}

export function linkStatus(link: Pick<ShortLink, 'isActive' | 'expiresAt' | 'activatesAt' | 'moderationStatus'>) {
  const now = new Date();
  if (link.moderationStatus === 'BLOCKED') return 'blocked';
  if (!link.isActive) return 'disabled';
  if (link.expiresAt && link.expiresAt <= now) return 'expired';
  if (link.activatesAt && link.activatesAt > now) return 'scheduled';
  return 'active';
}

export function serializeLink(link: LinkWithDomain & { folder?: { id: string; name: string; color: string } | null; campaignLinks?: { campaign: { id: string; name: string } }[] }) {
  return {
    id: link.id,
    code: link.code,
    shortUrl: shortUrl(link),
    destinationUrl: link.destinationUrl,
    title: link.title,
    description: link.description,
    tags: link.tags,
    campaignName: link.campaignName,
    campaigns: link.campaignLinks?.map((c) => c.campaign) ?? undefined,
    domainId: link.domainId,
    domain: link.domain?.hostname ?? null,
    folderId: link.folderId,
    folder: link.folder ?? null,
    isCustomAlias: link.isCustomAlias,
    redirectType: link.redirectType,
    isActive: link.isActive,
    hasPassword: Boolean(link.passwordHash),
    expiresAt: link.expiresAt,
    activatesAt: link.activatesAt,
    status: linkStatus(link),
    clickCount: link.clickCount,
    qrScanCount: link.qrScanCount,
    lastClickedAt: link.lastClickedAt,
    riskLevel: link.riskLevel,
    riskReasons: link.riskReasons,
    moderationStatus: link.moderationStatus,
    createdAt: link.createdAt,
    updatedAt: link.updatedAt,
  };
}

export const linkInclude = {
  domain: { select: { hostname: true } },
  folder: { select: { id: true, name: true, color: true } },
  campaignLinks: { select: { campaign: { select: { id: true, name: true } } } },
} satisfies Prisma.ShortLinkInclude;

function monthStart() {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

export async function monthlyUsage(userId: string, tx: Tx | typeof prisma = prisma) {
  return tx.shortLink.count({ where: { userId, createdAt: { gte: monthStart() } } });
}

/** Plan / ownership checks shared by single and bulk creation. Returns resolved relations. */
async function resolveCreateOptions(user: AuthUser, input: CreateLinkInput, tx: Tx) {
  if (input.alias && !user.limits.customAliases) throw planLimit(`Custom aliases are not available on the ${user.limits.name} plan`, { feature: 'customAliases' });
  if (input.password && !user.limits.passwordProtection) throw planLimit(`Password protection is not available on the ${user.limits.name} plan`, { feature: 'passwordProtection' });
  if (input.expiresAt && input.expiresAt <= new Date()) throw badRequest('Expiration must be in the future');
  if (input.expiresAt && input.activatesAt && input.activatesAt >= input.expiresAt) throw badRequest('Activation must be before expiration');

  let domain: { id: string; hostname: string } | null = null;
  if (input.domainId) {
    if (user.limits.customDomains < 1) throw planLimit(`Custom domains are not available on the ${user.limits.name} plan`, { feature: 'customDomains' });
    domain = await tx.customDomain.findFirst({ where: { id: input.domainId, userId: user.id }, select: { id: true, hostname: true, status: true } }).then((d) => {
      if (!d) throw notFound('Domain not found');
      if (d.status !== 'VERIFIED') throw badRequest('Domain must be verified before links can use it');
      return d;
    });
  }
  if (input.folderId) {
    const f = await tx.folder.findFirst({ where: { id: input.folderId, userId: user.id }, select: { id: true } });
    if (!f) throw notFound('Folder not found');
  }
  let campaignId: string | null = null;
  if (input.campaignName && user.limits.campaigns) {
    const c = await tx.campaign.upsert({
      where: { userId_name: { userId: user.id, name: input.campaignName } },
      update: {},
      create: { userId: user.id, name: input.campaignName },
      select: { id: true },
    });
    campaignId = c.id;
  }
  return { domain, campaignId };
}

async function insertLink(user: AuthUser, input: CreateLinkInput, destination: string, risk: Awaited<ReturnType<typeof checkDestination>>['risk'], tx: Tx) {
  const { domain, campaignId } = await resolveCreateOptions(user, input, tx);
  const domainKey = domain?.id ?? '';
  const passwordHash = input.password ? await bcrypt.hash(input.password, 10) : null;
  const base = {
    userId: user.id,
    domainKey,
    domainId: domain?.id ?? null,
    destinationUrl: destination,
    title: input.title?.trim() || null,
    description: input.description?.trim() || null,
    tags: [...new Set((input.tags ?? []).map((t) => t.toLowerCase()))],
    campaignName: input.campaignName ?? null,
    folderId: input.folderId ?? null,
    expiresAt: input.expiresAt ?? null,
    activatesAt: input.activatesAt ?? null,
    passwordHash,
    redirectType: input.redirectType ?? env.DEFAULT_REDIRECT_TYPE,
    riskLevel: risk.level,
    riskReasons: risk.reasons,
    moderationStatus: risk.level === 'MEDIUM' ? ('FLAGGED' as const) : ('NONE' as const),
  };

  let link: ShortLink | null = null;
  if (input.alias) {
    const code = validateCustomAlias(input.alias);
    const exists = await tx.shortLink.findUnique({ where: { domainKey_code: { domainKey, code } }, select: { id: true } });
    if (exists) throw conflict(`The alias "${code}" is already taken`);
    // The unique index is the real guard; a concurrent insert surfaces as P2002 → 409.
    link = await tx.shortLink.create({ data: { ...base, code, isCustomAlias: true } });
  } else {
    // Random codes: retry on collision using a savepoint-free approach (pre-check + unique index).
    for (let attempt = 0; attempt < 6 && !link; attempt++) {
      const code = randomCode(attempt < 3 ? 7 : 8);
      const taken = await tx.shortLink.findUnique({ where: { domainKey_code: { domainKey, code } }, select: { id: true } });
      if (taken) continue;
      link = await tx.shortLink.create({ data: { ...base, code } });
    }
    if (!link) throw new AppError(500, 'CODE_EXHAUSTED', 'Could not allocate a short code, please retry');
  }
  if (campaignId) await tx.campaignLink.create({ data: { campaignId, linkId: link.id } });
  await invalidateLink(domainKey, link.code); // clear any negative-cache entry
  return link;
}

/** Serialises creations per user so monthly limits cannot be raced. */
async function lockUser(tx: Tx, userId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
}

export async function createLink(user: AuthUser, input: CreateLinkInput) {
  const { url, risk } = await checkDestination(input.url);
  const link = await prisma.$transaction(async (tx) => {
    await lockUser(tx, user.id);
    const used = await monthlyUsage(user.id, tx);
    if (used >= user.limits.linksPerMonth) {
      throw planLimit(`You've reached your monthly limit of ${user.limits.linksPerMonth} links on the ${user.limits.name} plan`, { feature: 'linksPerMonth', used });
    }
    return insertLink(user, input, url, risk, tx);
  });
  if (risk.level === 'MEDIUM') {
    void notify(user.id, 'link.flagged', 'Link flagged for review', `Your link /${link.code} was flagged for manual review: ${risk.reasons.join('; ')}. Visitors will see a warning page until it is reviewed.`);
  }
  return prisma.shortLink.findUniqueOrThrow({ where: { id: link.id }, include: linkInclude });
}

export interface BulkResult {
  index: number;
  ok: boolean;
  link?: ReturnType<typeof serializeLink>;
  error?: string;
}

export async function bulkCreate(user: AuthUser, rows: CreateLinkInput[]): Promise<BulkResult[]> {
  if (!user.limits.bulkCreate) throw planLimit(`Bulk creation is not available on the ${user.limits.name} plan`, { feature: 'bulkCreate' });
  if (rows.length > user.limits.bulkMax) throw badRequest(`At most ${user.limits.bulkMax} links per bulk request`);
  const results: BulkResult[] = [];
  for (let i = 0; i < rows.length; i++) {
    try {
      const link = await createLink(user, rows[i]);
      results.push({ index: i, ok: true, link: serializeLink(link) });
    } catch (e) {
      const msg = e instanceof AppError ? e.message : e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' ? 'Alias already taken' : 'Failed to create link';
      results.push({ index: i, ok: false, error: msg });
      if (e instanceof AppError && e.code === 'PLAN_LIMIT') {
        for (let j = i + 1; j < rows.length; j++) results.push({ index: j, ok: false, error: msg });
        break;
      }
    }
  }
  return results;
}

export async function getOwnedLink(userId: string, id: string) {
  const link = await prisma.shortLink.findFirst({ where: { id, userId }, include: linkInclude });
  if (!link) throw notFound('Link not found');
  return link;
}

export async function updateLink(user: AuthUser, id: string, input: UpdateLinkInput) {
  const existing = await getOwnedLink(user.id, id);
  const data: Prisma.ShortLinkUpdateInput = {};
  if (input.url !== undefined) {
    const { url, risk } = await checkDestination(input.url);
    data.destinationUrl = url;
    data.riskLevel = risk.level;
    data.riskReasons = risk.reasons;
    if (existing.moderationStatus !== 'BLOCKED') data.moderationStatus = risk.level === 'MEDIUM' ? 'FLAGGED' : 'NONE';
  }
  if (input.title !== undefined) data.title = input.title?.trim() || null;
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.tags !== undefined) data.tags = [...new Set(input.tags.map((t) => t.toLowerCase()))];
  if (input.isActive !== undefined) data.isActive = input.isActive;
  if (input.redirectType !== undefined) data.redirectType = input.redirectType;
  if (input.expiresAt !== undefined) data.expiresAt = input.expiresAt;
  if (input.activatesAt !== undefined) data.activatesAt = input.activatesAt;
  const expires = input.expiresAt !== undefined ? input.expiresAt : existing.expiresAt;
  const activates = input.activatesAt !== undefined ? input.activatesAt : existing.activatesAt;
  if (expires && activates && activates >= expires) throw badRequest('Activation must be before expiration');
  if (input.password !== undefined) {
    if (input.password && !user.limits.passwordProtection) throw planLimit(`Password protection is not available on the ${user.limits.name} plan`, { feature: 'passwordProtection' });
    data.passwordHash = input.password ? await bcrypt.hash(input.password, 10) : null;
  }
  if (input.folderId !== undefined) {
    if (input.folderId) {
      const f = await prisma.folder.findFirst({ where: { id: input.folderId, userId: user.id } });
      if (!f) throw notFound('Folder not found');
      data.folder = { connect: { id: f.id } };
    } else data.folder = { disconnect: true };
  }
  if (input.campaignName !== undefined) {
    data.campaignName = input.campaignName || null;
  }
  const updated = await prisma.$transaction(async (tx) => {
    const l = await tx.shortLink.update({ where: { id }, data });
    if (input.campaignName && user.limits.campaigns) {
      const c = await tx.campaign.upsert({ where: { userId_name: { userId: user.id, name: input.campaignName } }, update: {}, create: { userId: user.id, name: input.campaignName } });
      await tx.campaignLink.upsert({ where: { campaignId_linkId: { campaignId: c.id, linkId: id } }, update: {}, create: { campaignId: c.id, linkId: id } });
    }
    return l;
  });
  await invalidateLink(updated.domainKey, updated.code);
  return prisma.shortLink.findUniqueOrThrow({ where: { id }, include: linkInclude });
}

export async function deleteLinks(userId: string, ids: string[]) {
  const links = await prisma.shortLink.findMany({ where: { id: { in: ids }, userId }, select: { id: true, domainKey: true, code: true } });
  await prisma.shortLink.deleteMany({ where: { id: { in: links.map((l) => l.id) } } });
  await Promise.all(links.map((l) => invalidateLink(l.domainKey, l.code)));
  return links.length;
}

export async function setLinksActive(userId: string, ids: string[], isActive: boolean) {
  const links = await prisma.shortLink.findMany({ where: { id: { in: ids }, userId }, select: { id: true, domainKey: true, code: true } });
  await prisma.shortLink.updateMany({ where: { id: { in: links.map((l) => l.id) } }, data: { isActive } });
  await Promise.all(links.map((l) => invalidateLink(l.domainKey, l.code)));
  return links.length;
}
