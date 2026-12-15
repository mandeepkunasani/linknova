# Deployment guide

Target setup: **frontend on Vercel**, **API + redirect engine + click worker on Render**, **PostgreSQL and Redis (Key Value) on Render** (any managed Postgres/Redis works).

```
Browser ──► Vercel (React dashboard)  ──XHR──►  Render web service (Express)
Visitors ─► short domain (CNAME) ───────────────►   ├─ /api/*      dashboard + v1 API
                                                     ├─ /:code      redirect engine
                                                     └─ worker      click queue → PostgreSQL
                                                 PostgreSQL ◄─┘      Redis (cache, rate limits, queue)
```

The click worker runs inside the API process (1-second batches). Every instance drains the same Redis queue safely, so you can scale horizontally.

## 1. PostgreSQL

Create a database (Render → *New → PostgreSQL*). Copy the **internal** connection string for the API's `DATABASE_URL`. PostgreSQL 14+.

## 2. Redis

Render → *New → Key Value* (Redis-compatible). Use `noeviction` so queued click events are never dropped. Set the **internal** URL as `REDIS_URL`. Without Redis the API falls back to an in-memory store — fine for local dev, **not** for production (rate limits and queued clicks would be per-process and lost on restart).

## 3. Backend on Render

Either use the included `render.yaml` Blueprint (*New → Blueprint*, then fill the `sync: false` variables), or create a Web Service manually:

| Setting | Value |
|---|---|
| Root directory | `backend` |
| Runtime | Node 22 |
| Build command | `npm ci --include=dev && npm run build` |
| Pre-deploy command | `npx prisma migrate deploy` |
| Start command | `node dist/server.js` |
| Health check path | `/api/health` |

### Environment variables

| Variable | Required | Example / notes |
|---|---|---|
| `NODE_ENV` | ✓ | `production` |
| `DATABASE_URL` | ✓ | internal Postgres URL |
| `REDIS_URL` | ✓ (prod) | internal Key Value URL |
| `JWT_ACCESS_SECRET` | ✓ | ≥32 random chars (`openssl rand -hex 32`) |
| `ANALYTICS_SALT_SECRET` | ✓ | another random secret; rotating it resets unique-visitor estimation |
| `APP_URL` | ✓ | `https://linknova.vercel.app` |
| `API_URL` | ✓ | `https://linknova-api.onrender.com` |
| `SHORT_BASE_URL` | ✓ | default short domain, e.g. `https://lnk.yourbrand.com` (must route to the API) or the API URL |
| `CORS_ORIGINS` | ✓ | `https://linknova.vercel.app` (comma separated) |
| `COOKIE_SECURE` | ✓ | `true` |
| `COOKIE_SAMESITE` | ✓ | `none` when the dashboard and API are on different sites (vercel.app vs onrender.com). `lax` if both share a parent domain (e.g. `app.x.com` + `api.x.com`) — recommended, because some browsers block third-party cookies. |
| `TRUST_PROXY` | | `1` on Render; add 1 per extra proxy (e.g. Cloudflare) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `EMAIL_FROM` | for email | any SMTP provider (Resend, SES, Mailgun, Gmail app password). **Without SMTP in production, verification/reset emails are not sent.** |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | for Google sign-in | redirect URI `https://<API_URL>/api/auth/google/callback` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | for billing | test-mode keys from the Razorpay dashboard |
| `SAFE_BROWSING_API_KEY` | optional | Google Safe Browsing v4 Lookup API key |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | recommended | QR logo storage. Render's disk is ephemeral; without Cloudinary, uploaded logos disappear on redeploy. |
| `REQUIRE_EMAIL_VERIFICATION` | | `true` (default) |

### Database migrations

- Production: `npx prisma migrate deploy` (runs as the pre-deploy command / Docker start command). It only applies pending migrations from `backend/prisma/migrations`.
- Changing the schema during development: edit `prisma/schema.prisma`, then `npx prisma migrate dev --name <change>` against a dev database, and commit the generated folder.
- Seeding demo data in a non-production environment: `npm run db:seed`. **Don't seed production** — it creates accounts with known passwords.

### First admin
Sign up normally, then promote yourself once:
```sql
UPDATE "User" SET role = 'ADMIN' WHERE email = 'you@yourcompany.com';
```

## 4. Frontend on Vercel

1. *Add New → Project*, import the repo, **Root Directory = `frontend`**. Framework preset: Vite (`vercel.json` is included and adds SPA rewrites).
2. Environment variable: `VITE_API_URL=https://linknova-api.onrender.com` (public value; never put secrets in `VITE_*`).
3. Deploy, then put the Vercel URL into the API's `APP_URL` and `CORS_ORIGINS` and redeploy the API.

## 5. Google OAuth

Google Cloud Console → *APIs & Services → Credentials → OAuth client ID (Web)*:
- Authorized redirect URI: `https://<API host>/api/auth/google/callback`
- Scopes used: `openid email profile`.
The callback sets the refresh cookie and sends the browser to `{APP_URL}/auth/callback`, which exchanges it for an access token. Accounts with the same verified email are linked automatically.

## 6. Razorpay (test mode)

1. Dashboard → *Settings → API Keys* → generate **test** keys → set `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`.
2. *Settings → Webhooks* → URL `https://<API host>/api/billing/webhook`, secret = `RAZORPAY_WEBHOOK_SECRET`, events `payment.captured`, `order.paid`, `payment.failed`.
3. Prices are defined server-side in `backend/src/config/plans.ts` (₹799 Pro, ₹2,499 Business per 30 days). The client never sends an amount.
4. Each successful payment adds 30 days. Plans are not auto-renewed; when `currentPeriodEnd` passes, the account is treated as FREE automatically.

Use Razorpay's test cards/UPI IDs to complete checkout.

## 7. Docker

```bash
docker compose up --build         # postgres, redis, api (:4000), web (:8080)
```
`backend/Dockerfile` runs `prisma migrate deploy` before starting. For production images, pass real secrets via your orchestrator, not the compose defaults.

## 8. Production checklist
- [ ] Strong `JWT_ACCESS_SECRET` and `ANALYTICS_SALT_SECRET`
- [ ] `COOKIE_SECURE=true`, correct `COOKIE_SAMESITE`, `CORS_ORIGINS` = exact dashboard origin(s)
- [ ] Redis configured (`/admin/health` shows `cache: redis`)
- [ ] SMTP configured and a test email received
- [ ] Cloudinary configured if QR logos are offered
- [ ] Safe Browsing key configured (otherwise only heuristics run)
- [ ] Short domain DNS + TLS done (see CUSTOM_DOMAINS.md)
- [ ] First admin promoted; seed script **not** run
- [ ] Backups enabled on the Postgres instance
