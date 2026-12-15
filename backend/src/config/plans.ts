import type { Plan } from '../generated/prisma/client';

export interface PlanLimits {
  name: string;
  priceInr: number; // monthly, in rupees
  linksPerMonth: number;
  customAliases: boolean;
  passwordProtection: boolean;
  advancedAnalytics: boolean; // geo / device / browser / referrer / hourly breakdowns
  analyticsRetentionDays: number; // max date range that can be queried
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

export const PLANS: Record<Plan, PlanLimits> = {
  FREE: {
    name: 'Free',
    priceInr: 0,
    linksPerMonth: 25,
    customAliases: false,
    passwordProtection: false,
    advancedAnalytics: false,
    analyticsRetentionDays: 30,
    csvExport: false,
    qrLogos: false,
    maxQrCodes: 5,
    campaigns: false,
    customDomains: 0,
    bulkCreate: false,
    bulkMax: 0,
    apiAccess: false,
    apiRequestsPerMinute: 0,
  },
  PRO: {
    name: 'Pro',
    priceInr: 799,
    linksPerMonth: 1000,
    customAliases: true,
    passwordProtection: true,
    advancedAnalytics: true,
    analyticsRetentionDays: 365,
    csvExport: true,
    qrLogos: true,
    maxQrCodes: 200,
    campaigns: true,
    customDomains: 0,
    bulkCreate: false,
    bulkMax: 0,
    apiAccess: false,
    apiRequestsPerMinute: 0,
  },
  BUSINESS: {
    name: 'Business',
    priceInr: 2499,
    linksPerMonth: 10000,
    customAliases: true,
    passwordProtection: true,
    advancedAnalytics: true,
    analyticsRetentionDays: 730,
    csvExport: true,
    qrLogos: true,
    maxQrCodes: 5000,
    campaigns: true,
    customDomains: 5,
    bulkCreate: true,
    bulkMax: 500,
    apiAccess: true,
    apiRequestsPerMinute: 120,
  },
};

export type PlanFeature = {
  [K in keyof PlanLimits]: PlanLimits[K] extends boolean ? K : never;
}[keyof PlanLimits];
