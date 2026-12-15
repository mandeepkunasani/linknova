import { kv } from '../lib/kv';
import { prisma } from '../lib/prisma';
import type { ModerationStatus, RiskLevel } from '../generated/prisma/client';

export interface CachedLink {
  id: string;
  userId: string;
  destinationUrl: string;
  isActive: boolean;
  passwordHash: string | null;
  expiresAt: string | null;
  activatesAt: string | null;
  redirectType: number;
  moderationStatus: ModerationStatus;
  riskLevel: RiskLevel;
  ownerSuspended: boolean;
  conversionCampaignId: string | null;
  utm: Record<string, string>;
}

const TTL = 300;

function utmFor(c?: { utmSource: string | null; utmMedium: string | null; utmCampaign: string | null }) {
  const out: Record<string, string> = {};
  if (c?.utmSource) out.utm_source = c.utmSource;
  if (c?.utmMedium) out.utm_medium = c.utmMedium;
  if (c?.utmCampaign) out.utm_campaign = c.utmCampaign;
  return out;
}
const NEG_TTL = 30;
const key = (domainKey: string, code: string) => `link:${domainKey || '_'}:${code}`;

/** Redirect lookup: Redis first, then a single indexed (domainKey, code) query. */
export async function getLinkForRedirect(domainKey: string, code: string): Promise<CachedLink | null> {
  const k = key(domainKey, code);
  try {
    const hit = await kv.get(k);
    if (hit !== null) return hit === 'null' ? null : (JSON.parse(hit) as CachedLink);
  } catch {
    /* cache unavailable — fall through to DB */
  }
  const link = await prisma.shortLink.findUnique({
    where: { domainKey_code: { domainKey, code } },
    select: {
      id: true, userId: true, destinationUrl: true, isActive: true, passwordHash: true, expiresAt: true, activatesAt: true,
      redirectType: true, moderationStatus: true, riskLevel: true,
      user: { select: { status: true } },
      campaignLinks: { select: { campaign: { select: { id: true, conversionTracking: true, utmSource: true, utmMedium: true, utmCampaign: true } } }, orderBy: { addedAt: 'asc' } },
    },
  });
  const value: CachedLink | null = link
    ? {
        id: link.id, userId: link.userId, destinationUrl: link.destinationUrl, isActive: link.isActive, passwordHash: link.passwordHash,
        expiresAt: link.expiresAt?.toISOString() ?? null, activatesAt: link.activatesAt?.toISOString() ?? null,
        redirectType: link.redirectType, moderationStatus: link.moderationStatus, riskLevel: link.riskLevel,
        ownerSuspended: link.user.status !== 'ACTIVE',
        conversionCampaignId: link.campaignLinks.find((c) => c.campaign.conversionTracking)?.campaign.id ?? null,
        utm: utmFor(link.campaignLinks[0]?.campaign),
      }
    : null;
  try {
    await kv.set(k, JSON.stringify(value), value ? TTL : NEG_TTL);
  } catch {
    /* ignore */
  }
  return value;
}

export async function invalidateLink(domainKey: string, code: string) {
  try {
    await kv.del(key(domainKey, code));
  } catch {
    /* ignore */
  }
}

export async function invalidateLinksById(ids: string[]) {
  if (!ids.length) return;
  const links = await prisma.shortLink.findMany({ where: { id: { in: ids } }, select: { domainKey: true, code: true } });
  await Promise.all(links.map((l) => invalidateLink(l.domainKey, l.code)));
}

export async function invalidateUserLinks(userId: string) {
  const links = await prisma.shortLink.findMany({ where: { userId }, select: { domainKey: true, code: true } });
  await Promise.all(links.map((l) => invalidateLink(l.domainKey, l.code)));
}
