# Deployment

Target: **Cloudflare Workers** (via `@opennextjs/cloudflare`) + **Cloudflare R2**
(media) + **Supabase** (Postgres + Auth, EU/Frankfurt region). Final domain:
`gulbenesms.lv`, with media on `media.gulbenesms.lv`.

> Verify versions against current docs at deploy time — this area moves fast.
> `@opennextjs/cloudflare` is Cloudflare's recommended adapter for Next.js on
> Workers and requires **Wrangler ≥ 3.99.0**.

## One-time setup

### 1. Supabase
1. Create a project in the **EU (Frankfurt)** region (GDPR).
2. Run the migrations in `supabase/migrations/` (RLS from `docs/schemas.md`).
3. Disable public sign-ups (Authentication → Sign In / Providers → "Allow new
   users to sign up" off); create the single admin user manually. RLS treats
   every authenticated user as the admin, so sign-up must stay disabled.
4. Copy `Project URL`, `anon` key, and `service_role` key.

### 2. Cloudflare R2
1. Create a bucket (e.g. `gms-media-prod`; separate `gms-media-dev` for dev).
2. Attach a **custom domain** `media.gulbenesms.lv` for public reads → set as
   `NEXT_PUBLIC_MEDIA_BASE_URL`.
3. For local dev, create an R2 API token (S3-compatible) for the dev bucket.

### 3. Next.js + adapter
```bash
pnpm add @opennextjs/cloudflare
pnpm add -D wrangler
```
Create `wrangler.jsonc` (the adapter can scaffold it) with the R2 binding:
```jsonc
{
  "name": "gulbenes-muzikas-skola",
  "main": ".open-next/worker.js",
  "compatibility_date": "2025-03-01",
  "compatibility_flags": ["nodejs_compat"],
  "assets": { "directory": ".open-next/assets", "binding": "ASSETS" },
  "r2_buckets": [
    { "binding": "MEDIA", "bucket_name": "gms-media-prod" }
  ]
}
```
Add scripts to `package.json`:
```json
{
  "preview": "opennextjs-cloudflare build && wrangler dev",
  "deploy":  "opennextjs-cloudflare build && wrangler deploy --env=\"\"",
  "deploy:preview": "opennextjs-cloudflare build && wrangler deploy --env preview"
}
```
Keep `build` as plain `next build`: `opennextjs-cloudflare build` calls
`pnpm build` internally, so pointing `build` at it would recurse. Locally, run
the deploy script as `pnpm run deploy` — bare `pnpm deploy` is a built-in pnpm
command and does not run our script.

`--env=""` explicitly targets the top-level (production) environment in
`wrangler.jsonc` and silences Wrangler's "multiple environments" warning.
`pnpm run deploy:preview` deploys the separate `preview` Worker
(`gulbenes-muzikas-skola-preview`, R2 bucket `gms-media-dev`, no custom domains).

### 4. Cloudflare Workers Builds (dashboard)
The Worker is connected to the Git repo and built by Cloudflare. In
**Workers & Pages → `gulbenes-muzikas-skola` → Settings → Build**:

| Setting        | Value                                     |
| -------------- | ----------------------------------------- |
| Build command  | `pnpm exec opennextjs-cloudflare build`   |
| Deploy command | `pnpm exec opennextjs-cloudflare deploy`  |

Do **not** use `pnpm run build` as the build command: it only runs `next build`
and never produces `.open-next/worker.js`, so the deploy step fails because
`wrangler.jsonc` points `main` at that file. The pnpm version comes from the
`packageManager` field in `package.json`.

Under **Settings → Build → Build variables and secrets** add the `NEXT_PUBLIC_*`
values. Next.js inlines them into the bundle at build time, so if they are
missing the site builds without a Supabase connection:

| Variable                        | Value                                   |
| ------------------------------- | --------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Supabase Project URL                    |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase `anon` key (mark as secret)    |
| `NEXT_PUBLIC_MEDIA_BASE_URL`    | `/api/media` (default if unset)         |

The `R2_*` keys from `.env.example` are for local dev only; the deployed Worker
uses the `MEDIA` R2 binding.

## Environment variables / secrets

Local (`.env.local`): see `README.md`. Production secrets go to the Worker via
Wrangler — **never commit them**:
```bash
wrangler secret put NEXT_PUBLIC_SUPABASE_URL
wrangler secret put NEXT_PUBLIC_SUPABASE_ANON_KEY
wrangler secret put SUPABASE_SERVICE_ROLE_KEY
```
(`NEXT_PUBLIC_*` values are also inlined at build time; keep build env and Worker
secrets consistent.)

> **`NEXT_PUBLIC_MEDIA_BASE_URL` is build-time only.** `pnpm deploy` builds locally
> and reads `.env.local`, so whatever is there ends up in production. Never set it
> to a `http://localhost…` URL — that broke all images on the live site once. Use
> `/api/media` (same-origin R2 proxy, the default) or `https://media.gulbenesms.lv`
> only if that R2 custom domain is actually attached. The R2 binding means no R2 keys are needed in the Worker.

## Build constraints

- **Node.js runtime only** — never `export const runtime = 'edge'`.
- **No `cookies()` in `middleware.ts`** on Workers — gate `/admin` in server
  components/actions instead (`requireAdmin()`).
- **Worker ≤ 3 MiB gzipped** (free plan). After build, check the size Wrangler
  reports. If close, audit the server bundle: dynamic-import heavy deps, avoid
  bundling image libs server-side, trim unused locales.

## CI/CD (GitHub Actions)

Pipeline on PR and on `main`:
1. `pnpm install`
2. `pnpm lint && pnpm typecheck && pnpm test`
3. `pnpm build`
4. On `main` only: `opennextjs-cloudflare build && wrangler deploy` (using a
   `CLOUDFLARE_API_TOKEN` repo secret).

Use a preview deploy (branch/PR) so the school can review before production.

## DNS cutover (replacing the old site)

Plan with whoever controls `gulbenesms.lv` DNS:
1. Deploy and fully validate on a temporary hostname / preview URL.
2. Get school sign-off (content, design, accessibility, QA, legal pages).
3. Pre-create `media.gulbenesms.lv` (R2) ahead of cutover.
4. Lower DNS TTL a day before cutover.
5. Point the apex/`www` record to the Worker. This is declared in `wrangler.jsonc`
   as `routes` with `custom_domain: true` for `gulbenesms.lv` and
   `www.gulbenesms.lv`, so each deploy creates/keeps the DNS record and
   certificate. Remove any existing apex/`www` A/AAAA/CNAME record first or the
   deploy fails. `env.preview` sets `routes: []` so preview never claims them.
   `www.gulbenesms.lv` permanently redirects to `gulbenesms.lv` (`redirects()` in
   `next.config.ts`), so the apex is the only canonical host.
6. Verify HTTPS, all 8 sections, admin login, an upload, and the legal pages on the
   live domain.
7. Set up redirects from any old WordPress URLs that have inbound links
   (`/galerija/`, `/kontakti/`, `/stundu-saraksts/`, etc.) to the new equivalents
   to preserve SEO.
8. Keep a rollback path (old site reachable) until the new site is confirmed stable.

## HTTPS / TLS settings

The edge certificate is issued and auto-renewed by Cloudflare (Google Trust
Services) for `gulbenesms.lv` + `www`. Nothing to renew manually.

Set once in the Cloudflare dashboard → SSL/TLS → Edge Certificates:

| Setting              | Value                                              |
| -------------------- | -------------------------------------------------- |
| Always Use HTTPS     | On (redirects `http://` → `https://`)              |
| Minimum TLS Version  | 1.2                                                |
| TLS 1.3              | On                                                 |
| HSTS                 | Sent by the app (`next.config.ts`), 6 months, includeSubDomains, no preload |

`public/.well-known/security.txt` publishes the school's contact for security
reports. Its `Expires` date must be bumped before it passes (currently 2027-11-28).

## Login rate limiting

Cloudflare dashboard → Security → WAF → Rate limiting rules: one rule matching
URI Path equals `/admin/pieslegties`, counted per IP → Block. Server Actions post
to the page URL, so this covers the login form. On the Free plan the period and
block duration are fixed at 10 s and only the path can be matched (e.g. 5
requests / 10 s); on Pro+ add `http.request.method eq "POST"` and use 5 requests /
1 min → block 10 min.

Optional DNS hardening: CAA records limiting issuance to Cloudflare's CAs
(`pki.goog`, `letsencrypt.org`, `ssl.com`, `digicert.com`).

Verify:
```bash
curl -sI http://gulbenesms.lv/            # expect 301 → https
curl -sI https://gulbenesms.lv/ | grep -i strict-transport
curl --tlsv1.1 --tls-max 1.1 https://gulbenesms.lv/   # expect failure
```

## Security headers

Two places, keep them in sync:

- `next.config.ts` `headers()` — every response rendered by the Worker (pages,
  route handlers). Also sets `poweredByHeader: false`.
- `public/_headers` — static files served directly by the `ASSETS` binding
  (`/_next/static/*`, `/favicon.ico`, `/brand/*`), which bypass the Worker.

| Header                     | Value / notes                                              |
| -------------------------- | ---------------------------------------------------------- |
| Strict-Transport-Security  | `max-age=15552000; includeSubDomains` (6 months, no preload) |
| X-Content-Type-Options     | `nosniff`                                                  |
| Referrer-Policy            | `strict-origin-when-cross-origin`                          |
| X-Frame-Options            | `SAMEORIGIN` (plus CSP `frame-ancestors 'self'`)           |
| Permissions-Policy         | camera, microphone, geolocation, payment, usb disabled     |
| Content-Security-Policy    | **Enforced** (since 2026-11-28). Allows self, R2 media, Supabase (https + wss), Google Maps iframe. Pages only |

CSP changes: adding a new third-party embed or script means adding its origin
to the CSP. To test safely, temporarily rename the key in `next.config.ts` to
`Content-Security-Policy-Report-Only`, deploy, check the browser console on
every section (home, Galerija, Kontakti with map loaded, admin login + upload)
for `[Report Only] Refused to …` messages, then switch back to enforcing.
If something stops loading after a deploy, the console shows
`Refused to load …` with the blocked URL.

## Exposure surface

- `wrangler.jsonc` sets `workers_dev: false` and `preview_urls: false` for
  production, so the Worker answers only on `gulbenesms.lv` / `www`. The
  `preview` env keeps `workers_dev: true` (it has no domain).
- `public/.assetsignore` stops Wrangler from uploading `.DS_Store`, `.gitkeep`
  and source maps as public static files. Keep `public/` to files the site
  actually references; raw brand sources live in `assets/`.
- `/api/media/*` serves only the content prefixes the admin writes
  (`documents/`, `program-documents/`, `news/`, `achievements/`, `gallery/`).

Verify after deploy:
```bash
for p in /.DS_Store /brand/.gitkeep /brand/image.png /.env /.git/HEAD; do
  printf '%s ' "$p"; curl -s -o /dev/null -w '%{http_code}\n' "https://gulbenesms.lv$p"; done  # all 404
curl -sI https://gulbenesms.lv/ | grep -iE 'strict|nosniff|referrer|frame|permissions|content-security|powered'
curl -sI https://gulbenesms.lv/favicon.ico | grep -iE 'strict|nosniff|referrer|frame'
```
Then scan with https://securityheaders.com or Mozilla Observatory.

## Backups & ops

- Supabase: enable scheduled backups; keep migrations in git as the schema source.
- R2: media is the only large asset store — consider periodic export/lifecycle
  rules. Deleting content also deletes its R2 object (see `docs/admin.md`), so
  there's no orphan cleanup needed if that's done consistently.
- Monitor Worker errors (Cloudflare dashboard / Logpush) and uptime.
