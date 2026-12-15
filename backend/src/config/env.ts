import 'dotenv/config';
import { z } from 'zod';

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().optional(),

  // Public URLs
  APP_URL: z.string().url().default('http://localhost:5173'), // frontend
  API_URL: z.string().url().default('http://localhost:4000'), // this server
  SHORT_BASE_URL: z.string().url().default('http://localhost:4000'), // default short-link domain
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z.coerce.number().default(1),

  // Auth
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(30),
  COOKIE_SECURE: bool(false),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  REQUIRE_EMAIL_VERIFICATION: bool(true),

  // Google OAuth (optional)
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().optional(),

  // Email (optional — without SMTP, emails are logged to the console and the dev outbox)
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_SECURE: bool(false),
  EMAIL_FROM: z.string().default('LinkNova <no-reply@linknova.local>'),

  // Billing (optional — Razorpay test mode)
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),

  // URL reputation (optional — Google Safe Browsing v4 Lookup API)
  SAFE_BROWSING_API_KEY: z.string().optional(),

  // Storage for QR logos (optional Cloudinary; otherwise local ./uploads)
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  UPLOAD_DIR: z.string().default('uploads'),

  // Privacy
  ANALYTICS_SALT_SECRET: z.string().min(16).default('change-me-analytics-salt-secret'),

  // Default redirect status for new links
  DEFAULT_REDIRECT_TYPE: z.coerce.number().default(302),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';

export const features = {
  google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  smtp: Boolean(env.SMTP_HOST),
  razorpay: Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET),
  safeBrowsing: Boolean(env.SAFE_BROWSING_API_KEY),
  cloudinary: Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET),
  redis: Boolean(env.REDIS_URL),
};

export const shortHost = new URL(env.SHORT_BASE_URL).host.toLowerCase();
export const apiHost = new URL(env.API_URL).host.toLowerCase();
export const appHost = new URL(env.APP_URL).host.toLowerCase();
