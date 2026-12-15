# LinkNova API reference

Base URL: `{API_URL}/api` (e.g. `http://localhost:4000/api`). JSON in, JSON out.

## Conventions

- **Errors**: `{ "error": { "code": "…", "message": "…", "details": … } }`
  | Status | Code | Meaning |
  |---|---|---|
  | 400 | `BAD_REQUEST`, `VALIDATION_ERROR`, `BAD_JSON` | invalid input |
  | 401 | `UNAUTHORIZED` | missing/expired token or key |
  | 402 | `PLAN_LIMIT` | feature or quota not on your plan (`details.feature`) |
  | 403 | `FORBIDDEN` | wrong role, unverified email, or missing API scope |
  | 404 | `NOT_FOUND` | not found **or not yours** (ownership is never revealed) |
  | 409 | `CONFLICT` | alias/domain/email already taken |
  | 422 | `UNSAFE_URL` | destination judged high-risk (`details.reasons`) |
  | 429 | `RATE_LIMITED` | slow down (`Retry-After` header) |
- **Dates**: ISO 8601. Analytics ranges use `from`/`to` as `YYYY-MM-DD` (UTC days, inclusive) and are clamped to your plan's history window.
- **Pagination**: `page` (1-based), `pageSize` (≤100); responses include `total`.

## 1. Public developer API (API keys, Business plan)

Authenticate with `Authorization: Bearer lnk_live_…` or `X-API-Key: lnk_live_…`. Each key has scopes and a per-key rate limit (120 req/min on Business). Keys stop working if the owner's plan no longer includes API access (`402`).

| Method | Path | Scope | Description |
|---|---|---|---|
| GET | `/v1/links` | links:read | List. Query: `search`, `status` (active·disabled·expired·scheduled·protected·flagged), `tag`, `folderId`, `campaign`, `domainId`, `page`, `pageSize` |
| POST | `/v1/links` | links:write | Create (body below) → `201 { data: Link }` |
| POST | `/v1/links/bulk` | links:write | `{ links: CreateLink[] }` (≤500) → `207 { data: [{ index, ok, link?, error? }] }` |
| GET | `/v1/links/:id` | links:read | Retrieve |
| PATCH | `/v1/links/:id` | links:write | Update (body below) |
| DELETE | `/v1/links/:id` | links:write | `204` |
| GET | `/v1/links/:id/analytics` | analytics:read | `{ summary, timeseries, countries, devices, referrers }`. Query: `from`, `to`, `interval` (day·week·month) |
| GET | `/v1/analytics/summary` | analytics:read | Account summary |

**CreateLink**
```json
{
  "url": "https://example.com/products/category/electronics/smartphones",
  "alias": "my-product",              // optional, Pro+; 3–50 chars [A-Za-z0-9_-]
  "domainId": "ck…",                  // optional, verified custom domain (Business)
  "title": "Smartphones", "description": "…",
  "tags": ["launch", "electronics"],
  "campaignName": "Product Launch",   // creates/attaches a campaign on Pro+, label otherwise
  "folderId": "ck…",
  "activatesAt": "2026-12-20T09:00:00+05:30",
  "expiresAt": "2027-01-31T23:59:00+05:30",
  "password": "secret",               // optional, Pro+
  "redirectType": 302                 // or 301
}
```
**UpdateLink**: any of `url`, `title`, `description`, `tags`, `campaignName`, `folderId`, `activatesAt`, `expiresAt`, `redirectType`, `isActive`, `password` (`null` removes it). The short code and domain cannot change (printed QR codes keep working).

**Link object** (abridged)
```json
{ "id": "…", "code": "my-product", "shortUrl": "https://lnk.example/my-product", "destinationUrl": "…",
  "status": "active|disabled|expired|scheduled|blocked", "clickCount": 412, "qrScanCount": 31,
  "hasPassword": false, "redirectType": 302, "tags": [], "riskLevel": "SAFE|LOW|MEDIUM|HIGH",
  "moderationStatus": "NONE|FLAGGED|BLOCKED", "createdAt": "…" }
```

**Example**
```bash
curl -X POST "$API/api/v1/links" -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"url":"https://example.com/sale","alias":"sale","tags":["promo"]}'
```

## 2. Dashboard API (user session)

Authenticate with `Authorization: Bearer <accessToken>`. The access token (15 min) comes from login/signup/refresh; the refresh token lives in an httpOnly cookie scoped to `/api/auth`.

### Auth — `/auth`
| Method | Path | Notes |
|---|---|---|
| POST | `/signup` | `{ name, email, password }` (≥8 chars, letters+digits). Sends verification email. |
| POST | `/login` | `{ email, password }` → `{ accessToken, user, plan, limits }` + refresh cookie |
| POST | `/refresh` | rotates the refresh cookie; reusing an old token revokes the whole session family |
| POST | `/logout`, `/logout-all` | revoke current / all sessions |
| GET, PATCH | `/me` | profile (`name`, `avatarUrl`) |
| POST | `/change-password` | `{ currentPassword?, newPassword }`; signs out other sessions |
| POST | `/verify-email` | `{ token }` (single use, 24 h) |
| POST | `/resend-verification` | |
| POST | `/forgot-password` | `{ email }` — same response whether or not the account exists |
| POST | `/reset-password` | `{ token, password }` (single use, 1 h); revokes all sessions |
| GET, DELETE | `/sessions`, `/sessions/:id` | list / revoke sessions |
| GET | `/providers` | which sign-in providers are configured |
| GET | `/google` → `/google/callback` | OAuth flow; ends at `{APP_URL}/auth/callback` |

### Links — `/links`
`GET /` (same filters as v1 plus `sort`=createdAt·clicks·title·lastClickedAt, `order`), `POST /` (verified email required), `POST /bulk`, `POST /bulk-action` `{ ids, action: delete|enable|disable|move, folderId? }`, `GET /meta` (tags + monthly usage), `GET /check-alias?alias=&domainId=`, `GET|PATCH|DELETE /:id`.

### Analytics — `/analytics`
Common query: `from`, `to`, `interval`, `tz` (IANA, for hourly), and optionally one of `linkId`, `campaignId`, `domainId`.
| Path | Plan |
|---|---|
| `/summary`, `/timeseries`, `/top-links`, `/dashboard` | all (dashboard includes `advanced` only on Pro+) |
| `/hourly`, `/breakdown/:dimension` (country·region·city·device·browser·os·referrer·referrerDomain·source) | Pro+ |
| `/export.csv` | Pro+ |

`uniqueVisitors` is always an **estimate**; see SECURITY.md.

### QR codes — `/qr`
`GET /`, `POST /` `{ linkId, name, fgColor, bgColor, size (128–2048), margin (0–10), errorCorrection (L·M·Q·H), logoUrl? }`, `PATCH /:id`, `DELETE /:id`, `GET /:id/download?format=png|svg`, `POST /preview` (returns an image), `POST /logo` `{ dataUrl }` (PNG/JPEG/WebP ≤ ~500 KB, Pro+). Contrast below 3:1 is rejected. Encoded URL: `{shortUrl}?qr={qrId}`.

### Campaigns — `/campaigns` (Pro+)
`GET /`, `POST /` `{ name, description?, utmSource?, utmMedium?, utmCampaign?, startDate?, endDate?, conversionTracking?, linkIds? }`, `GET /compare?ids=a,b,c&from&to`, `GET|PATCH|DELETE /:id`, `POST /:id/links` `{ linkIds }`, `DELETE /:id/links/:linkId`, `GET /:id/export.csv`.

### Folders — `/folders`
`GET /`, `POST /` `{ name, color? }`, `PATCH /:id`, `DELETE /:id` (links become unfiled).

### Custom domains — `/domains` (Business)
`GET /`, `POST /` `{ hostname }`, `POST /:id/verify`, `DELETE /:id` (only when no links use it).

### API keys — `/api-keys`
`GET /`, `POST /` `{ name, scopes }` → `{ key, secret }` (**secret returned once**), `DELETE /:id` (revoke), `GET /usage`.

### Billing — `/billing`
`GET /plans`, `GET /`, `POST /checkout` `{ plan: PRO|BUSINESS }` → Razorpay order, `POST /verify` `{ orderId, paymentId, signature }`, `POST /cancel`, `POST /resume`, `POST /webhook` (Razorpay, HMAC-verified on the raw body).

### Notifications — `/notifications`
`GET /`, `POST /read-all`, `POST /:id/read`.

### Admin — `/admin` (role ADMIN)
`GET /stats`, `GET /analytics`, `GET /users`, `PATCH /users/:id` `{ status?, role?, plan?, periodDays? }`, `GET /links?filter=all|flagged|blocked|reported|risky`, `POST /links/:id/moderate` `{ action: block|unblock|approve, note? }`, `GET /reports`, `PATCH /reports/:id` `{ status: RESOLVED|DISMISSED, note?, blockLink? }`, `GET /subscriptions`, `GET /audit`, `GET /health`.

### Public — `/public` (no auth, rate limited)
| Method | Path | Body |
|---|---|---|
| POST | `/report` | `{ url, reason: phishing·malware·spam·scam·illegal·impersonation·other, details?, email? }` |
| POST | `/conversions` | `{ clickId, event?, value? }` — `clickId` is the `lnk_cid` query parameter added to destinations of conversion-tracked campaigns (30-day window, deduplicated per click+event) |
| GET | `/config` | public URLs |

## 3. Redirect endpoints (short domain)

| Request | Response |
|---|---|
| `GET /:code` | 301/302 to destination · 401 password page · 200 warning interstitial (flagged) · 404 not found/scheduled · 410 disabled/expired · 451 blocked |
| `GET /:code?qr=<id>` | same, attributed as a QR scan |
| `POST /:code/unlock` | form field `password`; 10 attempts/min per IP+code |
| `GET /api/health` | `{ status, db, cache }` |
