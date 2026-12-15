export type Plan = 'FREE' | 'PRO' | 'BUSINESS';

export interface PlanLimits {
  name: string;
  priceInr: number;
  linksPerMonth: number;
  customAliases: boolean;
  passwordProtection: boolean;
  advancedAnalytics: boolean;
  analyticsRetentionDays: number;
  csvExport: boolean;
  qrLogos: boolean;
  maxQrCodes: number;
  campaigns: boolean;
  customDomains: number;
  bulkCreate: boolean;
  bulkMax: number;
  apiAccess: boolean;
  apiRequestsPerMinute: number;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'USER' | 'ADMIN';
  emailVerified: boolean;
  avatarUrl: string | null;
  createdAt?: string;
  hasPassword: boolean;
  googleLinked: boolean;
}

export type LinkStatus = 'active' | 'disabled' | 'expired' | 'scheduled' | 'blocked';

export interface Link {
  id: string;
  code: string;
  shortUrl: string;
  destinationUrl: string;
  title: string | null;
  description: string | null;
  tags: string[];
  campaignName: string | null;
  campaigns?: { id: string; name: string }[];
  domainId: string | null;
  domain: string | null;
  folderId: string | null;
  folder: { id: string; name: string; color: string } | null;
  isCustomAlias: boolean;
  redirectType: 301 | 302;
  isActive: boolean;
  hasPassword: boolean;
  expiresAt: string | null;
  activatesAt: string | null;
  status: LinkStatus;
  clickCount: number;
  qrScanCount: number;
  lastClickedAt: string | null;
  riskLevel: 'SAFE' | 'LOW' | 'MEDIUM' | 'HIGH';
  riskReasons: string[];
  moderationStatus: 'NONE' | 'FLAGGED' | 'BLOCKED';
  createdAt: string;
  updatedAt: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages?: number;
}

export interface Folder { id: string; name: string; color: string; linkCount: number; clicks: number; createdAt: string }
export interface Domain {
  id: string; hostname: string; status: 'PENDING' | 'VERIFIED' | 'FAILED'; verifiedAt: string | null; lastCheckedAt: string | null; lastError: string | null; createdAt: string; linkCount: number; devDomain: boolean;
  instructions: { txt: { type: string; name: string; value: string }; cname: { type: string; name: string; value: string; note: string }; hosting: string };
}
export interface Campaign {
  id: string; name: string; description: string | null; utmSource: string | null; utmMedium: string | null; utmCampaign: string | null; startDate: string | null; endDate: string | null;
  conversionTracking: boolean; createdAt: string; linkCount?: number; conversions?: number; clicks?: number; uniqueVisitors?: number; totalClicks?: number; growthPercent?: number | null;
}
export interface QRCodeItem {
  id: string; name: string; fgColor: string; bgColor: string; size: number; margin: number; errorCorrection: 'L' | 'M' | 'Q' | 'H'; logoUrl: string | null; scanCount: number; createdAt: string;
  link: { id: string; code: string; title: string | null; destinationUrl: string; shortUrl: string }; encodedUrl: string;
}
export interface Summary {
  range: { from: string; to: string; days: number };
  totalLinks: number; activeLinks: number; expiredLinks: number; totalClicks: number; totalQrScans: number; clicks: number; uniqueVisitors: number; qrScans: number;
  previousClicks: number; growthPercent: number | null; avgClicksPerLink: number; uniqueVisitorsNote: string;
}
export interface SeriesPoint { date: string; clicks: number; uniqueVisitors: number; qrScans: number }
export interface BreakdownItem { label: string; clicks: number; uniqueVisitors: number; share: number }
export interface TopLink { id: string; code: string; title: string | null; destinationUrl: string; domain: string | null; clicks: number; uniqueVisitors: number }
export interface Notification { id: string; type: string; title: string; body: string; readAt: string | null; createdAt: string }
