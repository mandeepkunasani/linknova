import path from 'node:path';
import express, { type Request } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { env, isProd } from './config/env';
import { prisma } from './lib/prisma';
import { kv } from './lib/kv';
import { devOutbox } from './lib/mailer';
import { errorHandler } from './middleware/error';
import { rateLimit } from './middleware/rateLimit';
import authRoutes from './routes/auth.routes';
import linkRoutes from './routes/links.routes';
import analyticsRoutes from './routes/analytics.routes';
import qrRoutes from './routes/qr.routes';
import campaignRoutes from './routes/campaigns.routes';
import folderRoutes from './routes/folders.routes';
import domainRoutes from './routes/domains.routes';
import apiKeyRoutes from './routes/apikeys.routes';
import v1Routes from './routes/v1.routes';
import billingRoutes from './routes/billing.routes';
import adminRoutes from './routes/admin.routes';
import publicRoutes from './routes/public.routes';
import notificationRoutes from './routes/notifications.routes';
import redirectRoutes from './routes/redirect.routes';

export function createApp() {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');

  app.use(helmet({ contentSecurityPolicy: { directives: { 'default-src': ["'self'"], 'style-src': ["'self'", "'unsafe-inline'"], 'img-src': ["'self'", 'data:'], 'form-action': ["'self'"] } }, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(compression());
  app.use(cookieParser());

  const origins = env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  const api = express.Router();
  api.use(cors({ origin: origins, credentials: true, exposedHeaders: ['Content-Disposition', 'X-RateLimit-Remaining'] }));
  api.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf; // for webhook signature checks
      },
    }),
  );
  api.use(rateLimit({ name: 'api-global', windowSeconds: 60, max: 600 }));

  api.get('/health', async (_req, res) => {
    let db = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      db = true;
    } catch {
      /* down */
    }
    const cache = await kv.ping();
    res.status(db ? 200 : 503).json({ status: db ? 'ok' : 'down', db, cache, cacheKind: kv.kind });
  });

  api.use('/auth', authRoutes);
  api.use('/links', linkRoutes);
  api.use('/analytics', analyticsRoutes);
  api.use('/qr', qrRoutes);
  api.use('/campaigns', campaignRoutes);
  api.use('/folders', folderRoutes);
  api.use('/domains', domainRoutes);
  api.use('/api-keys', apiKeyRoutes);
  api.use('/v1', v1Routes);
  api.use('/billing', billingRoutes);
  api.use('/admin', adminRoutes);
  api.use('/public', publicRoutes);
  api.use('/notifications', notificationRoutes);

  if (!isProd) {
    // Development helper: read emails captured when SMTP is not configured.
    api.get('/dev/emails', (_req, res) => res.json({ items: devOutbox }));
  }
  api.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown API route' } }));
  api.use(errorHandler);

  app.use('/api', api);
  app.use('/uploads', express.static(path.resolve(env.UPLOAD_DIR), { maxAge: '7d', fallthrough: false, index: false }));
  app.get('/robots.txt', (_req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'));
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/', (_req, res) => res.redirect(302, env.APP_URL));
  app.use('/', redirectRoutes);
  app.use(errorHandler);
  return app;
}
