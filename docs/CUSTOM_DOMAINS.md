# Custom domains

A branded domain such as `go.yourbrand.com` works only when **all three** of these are true. LinkNova checks the first; you (or your ops team) must do the other two.

1. **Ownership is verified** — a TXT record proves you control the domain.
2. **DNS points at LinkNova** — requests for the domain reach the LinkNova API server.
3. **The host accepts the domain and serves TLS** — your hosting provider must be told about the hostname so it routes it and issues a certificate.

If any one is missing the short links will not work, even if the dashboard says "verified".

## Step by step (production)

1. Dashboard → **Custom Domains** → *Add domain* → enter `go.yourbrand.com`. A subdomain is strongly recommended.
2. At your DNS provider create:

   | Type | Name | Value |
   |---|---|---|
   | TXT | `_linknova.go.yourbrand.com` | `linknova-verify=<token shown in the dashboard>` |
   | CNAME | `go.yourbrand.com` | the hostname of your API service, e.g. `linknova-api.onrender.com` |

   For an apex domain (`yourbrand.com`) you need ALIAS/ANAME/CNAME-flattening (Cloudflare, Route 53, DNSimple) or an A record to your host's IP.
3. **Add the domain to your host.** On Render: service → *Settings* → *Custom Domains* → add `go.yourbrand.com`, then wait for "Certificate issued". (Render may ask for its own verification record.)
4. Back in LinkNova click **Verify**. Verification does a live DNS TXT lookup; propagation can take minutes to hours. Errors are shown on the domain card.
5. When creating a link, choose the domain in the *Domain* selector. The same alias can exist on different domains.

### Using Cloudflare in front
- Proxy (orange cloud) works; set SSL mode to *Full (strict)*.
- Cloudflare adds `CF-IPCountry` (and, with the *Add visitor location headers* managed transform, region/city) which LinkNova uses for geographic analytics.
- Keep `TRUST_PROXY` equal to the number of proxies in front of the API (Cloudflare → Render = 2).

## How resolution works

The redirect engine reads the `Host` header. If it is the default short host (`SHORT_BASE_URL`) or the API host, links are looked up with `domainKey = ""`; otherwise the hostname is looked up among **verified** domains (cached for 2 minutes) and links are looked up by `(domainKey = domainId, code)`. Unknown or unverified hosts get a "domain not configured" page. Verifying or deleting a domain clears its cache entry.

## Local development

`*.localhost` resolves to `127.0.0.1` in modern browsers, and in non-production mode domains ending in `.localhost` or `.test` verify instantly (no DNS needed):

1. Log in as a Business user, add `go.brand.localhost`, click Verify.
2. Create a link on that domain with alias `shop`.
3. Open `http://go.brand.localhost:4000/shop` in Chrome or Firefox, or `curl -i -H "Host: go.brand.localhost" http://localhost:4000/shop`.

The seed data includes a verified `go.demo.localhost` domain with a `/store` link. Production refuses `.localhost`/`.test` domains.
