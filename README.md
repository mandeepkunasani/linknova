# LinkNova

Branded short links, QR codes, campaigns and privacy-conscious link analytics. A full-stack SaaS built with React, Express, PostgreSQL (Prisma) and Redis.

```
https://example.com/products/category/electronics/smartphones  →  https://lnk.yourbrand.com/my-product
```

## What's in the box

| Area | What works |
|---|---|
| **Auth** | Email + password signup/login, email verification, forgot/reset password, Google OAuth (authorization-code flow), 15-min JWT access tokens, httpOnly refresh cookies with **rotation and reuse detection**, session list and remote sign-out, USER/ADMIN roles, protected routes |
| **Links** | Random codes (unambiguous alphabet), custom aliases with live availability check, edit destination, enable/disable, delete, expiry, scheduled activation, password protection, description, tags, folders, campaign names, 301/302 per link, bulk create (paste or CSV upload, per-row results), bulk enable/disable/move/delete |
| **Redirect engine** | Host-based custom-domain resolution → Redis cache → single indexed `(domainKey, code)` lookup → active/moderation/schedule/expiry checks → password gate → async click event → redirect. Branded pages for expired, disabled, blocked, scheduled, not-found and flagged links. Analytics failures never break a redirect. |
| **QR codes** | Per-link QR codes with colours, size, quiet zone, error correction, brand logo (re-encoded server-side), live preview, saved designs, PNG + SVG download, **scans tracked separately** via a QR id that is validated against the link |
| **Analytics** | Totals, clicks vs. **estimated** unique visitors, active/expired links, avg clicks per link, daily/weekly/monthly series, growth vs. previous period, hourly traffic (in the viewer's time zone), country/region/city, device, browser, OS, referrer source, top links; link-, campaign-, domain- and account-level scopes; date-range filters; CSV export (formula-injection safe) |
| **Campaigns** | Create/edit/delete, add/remove links, UTM parameters appended at redirect time, side-by-side comparison chart and table, conversion tracking (`lnk_cid` click id + public conversion endpoint), CSV reports |
| **Custom domains** | Add domain, TXT ownership verification, CNAME/hosting instructions, status, assign to links, domain-level analytics, instant verification for `*.localhost`/`*.test` in development |
| **Security** | http/https only, no embedded credentials, private/loopback/link-local/metadata IPs and internal hostnames blocked, no self-referencing links, heuristic risk scoring + optional Google Safe Browsing, high-risk URLs refused, medium-risk links get a warning interstitial and enter the moderation queue, abuse reports (auto-flag at 3), Redis-backed rate limiting, password unlock brute-force limits, audit log, Helmet headers |
| **Developer API** | Scoped API keys (`links:read`, `links:write`, `analytics:read`), SHA-256 hashed at rest and shown once, revoke, per-key rate limits, usage chart, request history, in-app documentation |
| **Plans & billing** | FREE / PRO / BUSINESS limits enforced **on the server** for every request; Razorpay (test mode) orders, checkout signature verification and webhooks; payment history; plan falls back to FREE when the paid period ends |
| **Admin panel** | Platform stats and analytics, user management (suspend, role, plan grants), link moderation, abuse reports, subscriptions and revenue, system health (DB, cache, queue, process), audit log |
| **UI** | Dark and light themes, responsive layout with mobile drawer, Recharts charts, skeletons, toasts, empty states, reusable component kit |

### Not included
- **Team collaboration** (shared workspaces, member roles) is listed in the BUSINESS plan brief but is **not implemented**. The billing page says so.
- Recurring/auto-renewing subscriptions: each Razorpay payment buys a 30-day period (renew manually).

## Quick start (local, without Docker)

Requirements: Node 20.19+ (22 recommended), PostgreSQL 14+, Redis 6+ (optional in dev).

```bash
# 1. Database
createdb linknova

# 2. Backend
cd backend
cp .env.example .env            # set DATABASE_URL and a long JWT_ACCESS_SECRET
npm install                     # also runs `prisma generate`
npx prisma migrate deploy       # creates all tables
npm run db:seed                 # optional demo data (prints a demo API key)
npm run dev                     # http://localhost:4000

# 3. Frontend (new terminal)
cd frontend
cp .env.example .env            # VITE_API_URL=http://localhost:4000
npm install
npm run dev                     # http://localhost:5173
```

### Demo accounts (after seeding)

| Email | Password | Plan |
|---|---|---|
| admin@linknova.dev | Admin@12345 | Business + admin panel |
| business@linknova.dev | Demo@12345 | Business — 60 days of click history, campaigns, QR codes, a dev custom domain |
| pro@linknova.dev | Demo@12345 | Pro |
| free@linknova.dev | Demo@12345 | Free |

Try: `http://localhost:4000/my-product`, `/deck` (password `investor`), `/webinar` (expired), and `http://go.demo.localhost:4000/store` (custom domain; works in Chrome/Firefox because `*.localhost` resolves to 127.0.0.1).

**Emails in development:** without SMTP settings, verification and reset emails are printed to the API log and listed at `GET http://localhost:4000/api/dev/emails` (disabled in production).

## Quick start (Docker)

```bash
docker compose up --build
# dashboard http://localhost:8080 · API & short links http://localhost:4000
docker compose exec api npx tsx prisma/seed.ts   # optional demo data
```

## Project layout

```
backend/
  prisma/schema.prisma        data model (17 models), migrations/, seed.ts
  src/config                  env validation (zod), plan limits
  src/lib                     prisma, Redis/memory KV, crypto, mailer, storage
  src/middleware              auth, API keys, rate limiting, validation, errors
  src/services                links, redirect cache, URL safety, click queue, analytics, QR, billing …
  src/routes                  REST API + redirect engine
  tests/                      Vitest + Supertest integration tests (real PostgreSQL)
frontend/
  src/components              UI kit, charts, analytics panel, link form
  src/pages                   app/, admin/, auth/, public/
  e2e/                        Playwright tests
docs/                         API, deployment, custom domains, testing, security & privacy
```

## Scripts

| Backend | |
|---|---|
| `npm run dev` | API with hot reload |
| `npm run build` / `npm start` | compile to `dist/` and run |
| `npm run db:migrate` | `prisma migrate deploy` |
| `npm run db:seed` | demo data |
| `npm test` | 66 integration + unit tests (needs a test database, see docs/TESTING.md) |

| Frontend | |
|---|---|
| `npm run dev` / `npm run build` | Vite dev server / production build |
| `npm run test:e2e` | Playwright tests against a running, seeded backend |

## Documentation

- [docs/API.md](docs/API.md) — REST API and public v1 API reference
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Vercel + Render, PostgreSQL, Redis, env vars, migrations, OAuth, SMTP, Razorpay
- [docs/CUSTOM_DOMAINS.md](docs/CUSTOM_DOMAINS.md) — DNS and hosting setup for branded domains
- [docs/TESTING.md](docs/TESTING.md) — what is tested and how to run it
- [docs/SECURITY.md](docs/SECURITY.md) — threat model, redirect safety, privacy and analytics methodology
