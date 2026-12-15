# Security, privacy & analytics methodology

## Redirect safety
- **No open redirect.** The redirect engine only ever redirects to the `destinationUrl` stored for the link. No query parameter can change the target (tested with `?url=`, `?next=`, `?redirect=`).
- **Destination validation** (on create, update, bulk and API): `http`/`https` only; no `javascript:`, `data:`, `file:`…; no `user:pass@`; no localhost, `*.local`, `*.internal`, single-label hosts, cloud metadata hosts; no private, loopback, link-local, CGNAT or multicast IPs (IPv4 and IPv6, incl. IPv4-mapped); no links to LinkNova's own hosts or verified custom domains (prevents loops/chains); max 2,048 chars; control characters rejected.
- **SSRF**: the server never fetches user-supplied URLs. The only outbound calls are to fixed endpoints (Google Safe Browsing, Google OAuth, Razorpay, Cloudinary). QR logos are only read back from LinkNova's own storage paths.
- **Risk scoring**: heuristics (raw IPs, punycode, abused TLDs, deep subdomains, credential keywords, other shorteners, plain HTTP, `@` in path) plus optional Google Safe Browsing. HIGH → refused (`422`); MEDIUM → created but `FLAGGED`: visitors see a warning interstitial and the link enters the admin moderation queue.
- **Abuse**: public report form; three open reports auto-flag a link; admins can block (`451` page), approve or unblock; owners are notified. Suspending a user stops all of their links.
- **Output encoding**: all server-rendered pages escape user data; QR logos are re-encoded with sharp (no stored SVG/script content).

## Authentication & sessions
- Passwords: bcrypt (cost 12), letters+digits, ≥8 chars. Login responses don't reveal whether an email exists; unknown emails still run a bcrypt compare to equalise timing.
- Access tokens: HS256 JWT, 15 minutes, carry only user and session ids. The user, role, status and **plan are loaded from the database on every request**.
- Refresh tokens: 48 random bytes, stored as SHA-256 hashes, httpOnly cookie restricted to `/api/auth`. Each refresh rotates the token; presenting a rotated token revokes the entire family (theft detection) and writes an audit entry. Concurrent refreshes are resolved atomically.
- Email verification and reset tokens: random, hashed, single use, 24 h / 1 h; older tokens are invalidated when a new one is issued. Password reset/change revokes other sessions.
- Google OAuth uses a `state` cookie (CSRF) and only accepts Google-verified emails.

## Authorization
- Every resource query is scoped by `userId`; foreign ids return 404 (no existence leaks).
- Admin routes require `role = ADMIN`; admins cannot suspend or demote themselves.
- API keys: `lnk_live_` + 24 random bytes, SHA-256 hashed, shown once, scoped, revocable, and re-checked against the owner's current plan on every call.
- Plan limits are enforced server-side. Monthly link quotas use a per-user PostgreSQL advisory lock inside the creating transaction, so concurrent requests can't exceed the quota. Prices are server-side constants; payments are activated only after HMAC verification (checkout signature or webhook).

## Rate limits (Redis, fixed window)
| Scope | Limit |
|---|---|
| All `/api` per IP | 600/min |
| Auth endpoints per IP | 20/min; per email 10/15 min |
| Link creation per user | 60/min; bulk 5/min |
| Password unlock per IP+link | 10/min |
| v1 API per key | plan (120/min on Business) |
| Abuse reports per IP | 10/hour |

## Privacy & analytics methodology
LinkNova is designed so link owners can honestly tell their audience what is collected (the public `/privacy` page states it in plain language).

- **Stored per click**: time, link, QR code (if any), device type / browser / OS (from User-Agent), referrer **domain** and a source category, country/region/city **only if your CDN/edge sends geo headers** (`CF-IPCountry`, `X-Vercel-IP-*`, or `X-Geo-*`), a bot flag.
- **Never stored**: IP addresses (audit/abuse logs keep only keyed HMACs), full referrer URLs, cookies on visitors, fingerprints.
- **Raw clicks vs. estimated unique visitors**: *clicks* count every non-bot redirect. *Unique visitors* are estimated per link per UTC day with `HMAC(dailySalt, IP | User-Agent | linkId)`, where `dailySalt = HMAC(ANALYTICS_SALT_SECRET, date)`. Hashes can't be reversed or joined across days or links. Consequence: one person on two days or two devices counts twice; people behind the same NAT with identical browsers may count once. The UI labels the number "estimated" everywhere.
- **Bots** (crawlers, link previewers, curl, headless browsers) are stored with `isBot = true` and excluded from all counts.
- **Conversion tracking** is opt-in per campaign and only adds an opaque click id (`lnk_cid`) to destinations.

## Infrastructure
Helmet security headers, CSP on server-rendered pages, `X-Powered-By` disabled, JSON body limit 1 MB, Zod validation on every input, Prisma parameterised queries (raw SQL uses tagged templates; the only dynamic identifier is a whitelisted column name), CSV exports neutralise formula injection, secrets only in server environment variables.
