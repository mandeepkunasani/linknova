# Testing

## Backend — Vitest + Supertest (66 tests)

Integration tests exercise the real Express app against a real PostgreSQL database; Redis is replaced by the built-in in-memory store so tests are isolated. Tables are truncated before every test.

```bash
createdb linknova_test
cd backend
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/linknova_test npx prisma migrate deploy
npm test
```
Test settings live in `backend/.env.test` (adjust `DATABASE_URL` if your credentials differ).

| File | Covers |
|---|---|
| `tests/unit.test.ts` | URL validation (16 unsafe inputs incl. SSRF targets, `javascript:`, credentials, self-links), private-IP detection, risk heuristics, alias rules, random-code alphabet, CSV escaping + formula injection, range clamping, referrer classification, daily visitor-hash rotation, QR contrast |
| `tests/auth.test.ts` | signup, email verification (single-use tokens), unverified users blocked from creating links, duplicate email, password policy, login, refresh-token **rotation + reuse detection** (family revoked, audit logged), logout, suspended users, forgot/reset password (no account enumeration, sessions revoked) |
| `tests/links.test.ts` | random and custom links, **duplicate alias** (sequential and **concurrent race** — exactly one wins), edit/disable/delete, ownership isolation, search/filter/pagination, 301/302, async click recording (bots excluded, unique estimation, no raw IPs stored), expiry (incl. cached links), scheduled activation, password gate + brute-force limit, cache invalidation, custom-domain resolution via `Host`, flagged-link interstitial |
| `tests/features.test.ts` | QR PNG/SVG generation (dimensions checked), logo upload plan gating + re-encoding, scan attribution incl. forged QR ids; analytics summary/series/breakdowns/CSV and owner scoping; free-plan restrictions; campaigns, UTM injection, comparison, conversions (dedup, unknown ids); **atomic monthly link limits under concurrency**; client-claimed plans ignored; expired paid periods fall back to FREE; bulk create; API key hashing, show-once, scopes, revocation, downgrade; admin authorization, moderation, auto-flag at 3 reports, suspensions; security edge cases (SSRF, open redirect params, HTML escaping, auth rate limiting, malformed JSON) |
| `tests/billing.test.ts` | Razorpay checkout signature verification (valid, forged, other user's order) and webhook signature + idempotency — using locally computed HMACs, no network |

## Frontend — Playwright (6 tests)

End-to-end against the dev server and a running, **seeded** backend:

```bash
cd backend && npm run db:seed && npm run dev
cd frontend && npx playwright install chromium && npm run test:e2e
# or with an installed Chrome: PW_CHROME_CHANNEL=chrome npm run test:e2e
```

Covers: landing → signup navigation; guests redirected from protected routes; log in → create a custom-alias link (live availability check) → the alias actually redirects (HTTP 302 to the destination) → appears in search; analytics dashboard renders charts and breakdowns; QR designer live preview + save; free users see upgrade prompts, non-admins are bounced from `/admin`, admins reach moderation.

The QR test saves a new QR code each run; re-seed to reset.

## Type checks and builds
```bash
cd backend && npm run typecheck && npm run build
cd frontend && npm run build        # runs tsc -b then vite build
```

## What is not covered by automated tests
These depend on third-party services and credentials and were implemented against their documented APIs but **not exercised end-to-end**: Google OAuth token exchange, SMTP delivery, creating real Razorpay orders/checkout, Google Safe Browsing lookups, Cloudinary uploads, live DNS TXT verification (dev domains are tested), and the Docker images. Test each in a staging environment before launch.
