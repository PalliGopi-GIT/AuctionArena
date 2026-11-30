# Deployment

## Current verified state

| Surface           | Address                                                   | Status                                             |
| ----------------- | --------------------------------------------------------- | -------------------------------------------------- |
| Public client     | `https://auctionarena.pages.dev/`                         | Live preview, Development Clerk key                |
| Staging API       | `https://auctionarena-staging.palligopi1924.workers.dev/` | Live, `pk_test_`/Development issuer                |
| Production Worker | `auctionarena` (no deployed URL)                          | Not deployed; `CLERK_ISSUER` empty and fail-closed |

The public Pages build is a **preview**, not a production launch. It still
contains a development Clerk key and a bundle from before the current hardening
fixes. Refreshing it is a separate owner-approved deployment.

## Components

- **Cloudflare Pages** serves the React/Vite client from `dist/`.
- **Worker** (`apps/api/src/worker`) serves `/api/*`, WebSocket upgrades and the
  SPA fallback through the `ASSETS` binding.
- **Room Durable Objects** own one auction each: SQLite state, events,
  receipts, alarms and hibernating WebSockets.
- **Directory Durable Object** owns the cross-room projection, archives and
  deletion records.
- **Clerk** verifies sessions; production requirements are in
  [CLERK-PRODUCTION.md](CLERK-PRODUCTION.md).

The Worker name selects the Durable Object namespace. `auctionarena-staging`
and `auctionarena` therefore never share room storage. Migration tags in
`wrangler.jsonc` are applied per script; preserve every applied tag.

## Build

```sh
npm ci
npm run build          # typecheck + Vite build into dist/
npm run check:deploy   # rejects a missing Clerk key or leaked secret
npm run check:staging -- --config-only
```

For a production-key build:

```sh
npm run build:production
npm run check:deploy
```

`build:production` loads `.env.production.local` if present and refuses a
`sk_` secret in the build environment. Browser tests build their own output
directory and use synthetic identities; never deploy that artifact.

## Staging

Staging uses the Clerk Development instance. Its allowed origins are the
staging Worker hostname and the public Pages hostname.

```sh
npm run check:staging -- --config-only
# Optionally check remote secret names (never values):
npm run check:staging -- --remote --wrangler=<path-to-wrangler>
npx wrangler deploy --env staging
```

The preflight checks the issuer shape, exact origins, migration tags, bundle
guards and required secret **names**. It never prints secret values. A remote
check requires an authenticated Wrangler session and is read-only.

## Production

Production is **not deployed**. It becomes eligible only after:

1. The production Clerk instance exists and DNS/certificates are valid.
2. `CLERK_ISSUER` is the production Frontend API origin.
3. `ALLOWED_ORIGINS` contains only the production HTTPS origin.
4. `CLERK_SECRET_KEY` and `WS_TICKET_SECRET` are set as Worker secrets.
5. `VITE_CLERK_PUBLISHABLE_KEY` is the production `pk_live_` key in the Pages
   build.
6. `index.html` canonical/Open Graph URLs point at the production host, not
   `auctionarena.pages.dev`.
7. The owner approves the deployment and the domain/cutover plan.

Until then, do not replace the empty `CLERK_ISSUER` with a development value and
do not deploy the production environment. The Worker fails closed with `503` for
protected routes when the issuer is missing, empty, HTTP or has a path, and when
`ALLOWED_ORIGINS` is not set explicitly; localhost is not a deployed fallback.

## Security headers

- Worker and local Node responses use
  `packages/shared/src/http-security.ts`: `X-Content-Type-Options`,
  `Referrer-Policy`, `X-Frame-Options: DENY`, a minimal CSP
  (`base-uri 'self'; object-src 'none'; frame-ancestors 'none'`), a restrictive
  `Permissions-Policy`, and HSTS only on HTTPS requests.
- WebSocket `101` responses are passed through unchanged.
- Pages serves `public/_headers` after the next Pages deployment. Until that
  deployment, Pages responses only carry the platform defaults
  (`referrer-policy`, `x-content-type-options`).

The CSP deliberately does not restrict script or style sources. Clerk injects
its browser bundle, the app loads Google Fonts and uses inline styles; a partial
allowlist would break sign-in. Tightening it requires a tested nonce/hash design.

## Static assets and caching

- Player photos live under `public/assets/players/` and are content-addressed by
  player ID, not by hash. A replaced photo can be cached at the same URL.
- The catalog reports 224 bundled photos, 21 unconverted SVG placeholders and 5
  missing photos. Unconverted/missing entries render an initials avatar and do
  not request a non-existent image.
- The two largest assets are team logos `public/assets/teams/lsg.svg`
  (625,814 bytes, 421 paths plus an embedded bitmap) and
  `public/assets/teams/srh.svg` (184,739 bytes, 91 paths, no bitmap). No asset
  was rewritten or deleted.
- Do not purge or replace owner-supplied assets without approval.

## Backup and rollback

Before any remote change, record:

- the current Pages deployment ID and its `dist/` artifact;
- the current Worker version ID for each environment;
- the `wrangler.jsonc` values and applied migration tags;
- a logical export of staging rooms/directory if the change affects storage.

Roll back the frontend and Worker **together**. A new frontend can call API
routes that an old Worker does not serve. Never reset retained rooms or delete
storage to recover from a deployment error. Preserve fixtures `139DCB` and
`19B480` and all evidence.

## Post-deploy verification

```sh
curl -sS -o /dev/null -w '%{http_code}\n' https://<host>/
curl -sS -o /dev/null -w '%{http_code}\n' https://<host>/api/health
curl -sS -o /dev/null -w '%{http_code}\n' https://<host>/api/config
curl -sS -o /dev/null -w '%{http_code}\n' https://<host>/api/rooms
```

Expected: `200`, `200`, `200`, `401`. Then check:

- the response includes `x-content-type-options`, `referrer-policy`,
  `x-frame-options` and the CSP;
- `/api/config` reports the intended Clerk configuration and
  `localDevAuth: false`;
- a foreign origin gets no CORS allow header;
- a real session can open `/api/me` and one room;
- a WebSocket upgrade succeeds with a fresh ticket and fails without one;
- the room list does not leak another user's rooms.

Any production deployment, DNS change, domain purchase or auth cutover requires
explicit owner approval.
