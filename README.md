# AuctionArena

Run a private multiplayer cricket auction with IPL players and franchises. Hosts
choose a format and open bidding. Managers compete for players with a fixed
purse while spectators follow the auction live.

[Open the public preview](https://auctionarena.pages.dev/) ·
[Staging API](https://auctionarena-staging.palligopi1924.workers.dev/api/health)

> **Preview status.** The public site is a preview, not a production launch. It
> still uses Clerk's Development instance and a `pk_test_` key. Production auth
> is not configured, the production Worker is undeployed and fail-closed, and
> production capacity is unverified. Protected Worker requests return `503`
> until a real issuer and explicit allowed origins are supplied. See
> [Deployment](docs/DEPLOYMENT.md) and
> [Clerk Production readiness](docs/CLERK-PRODUCTION.md).

## Formats

| Format   | Players | Starting purse (lakh) | Squad |
| -------- | ------: | --------------------: | ----: |
| Quick    |      80 |                 6,000 |     5 |
| Standard |     120 |                 9,000 |    11 |
| Mega     |     250 |                12,000 |    11 |

Quick requires exactly three Indian and two overseas players. Standard and Mega
require at least seven Indian and at most four overseas players. Squads must
stay within the purse and the mode's composition rules.

## What the application does

- Hosts create a private room, choose a mode, share an invitation and approve
  the player order from the Overview.
- Members claim franchises and bid against a server-authoritative clock.
- The server validates every bid against budget, squad size, nationality
  composition and the current lot. Action IDs make retries idempotent; stale
  versions are rejected without discarding the room.
- Presence-only join/leave events advance replay history but no longer
  invalidate an otherwise current bid.
- Each room gets an independent, crypto-random lot sequence while the mode's
  player pool stays fixed.
- Results, squads, budgets, history, archives and account export/deletion are
  part of the application.

## Run locally

Use Node.js 22.15 or newer in the 22 series and npm. From the repository root:

```sh
npm ci
npm run dev:local
```

`dev:local` uses synthetic local identities and does not contact Clerk. For real
sign-in, configure the Clerk Development instance and run:

```sh
npm run dev:clerk
```

Local test identities are only valid in local development. Never put a Clerk
secret in a `VITE_*` variable. [Clerk setup](docs/CLERK-SETUP.md)

## Verify

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:local
npm run build
npm run check:deploy
npm run check:staging -- --config-only
```

Install the Playwright Chrome channel once before browser tests:

```sh
npx playwright install chrome
npm run test:e2e
npm run test:a11y
```

On 30 November 2026 the core suite passed **342/342** tests across 28 files,
the local integration suite passed **78/78**, authentication passed **17/17**,
Worker entry passed **21/21**, and the focused accessibility run passed **4/4**.
The final full browser run recorded **90 passed, 1 failed and 1 skipped**; the
lone mobile room-isolation failure passed on isolated rerun. Format, typecheck,
lint, build, deploy/staging preflights and the production dependency audit
passed with zero vulnerabilities. Exact evidence is kept in git-ignored local
release directories under `docs/reports/evidence/`.

## Engineering

React, Vite and TypeScript provide the client. Hono routes Worker requests to
SQLite-backed Durable Objects. Each room owns its ordered auction transitions,
timers, receipts and WebSocket broadcasts. A shared Directory maintains
cross-room projections, archives and deletion records. [Architecture](docs/ARCHITECTURE.md)

The local Node runtime remains the working development runtime. The Cloudflare
Worker and Durable Object path is the production target. Production capacity is
unverified; the 19 November local load evidence is in
[Performance](docs/PERFORMANCE.md).

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Clerk setup](docs/CLERK-SETUP.md)
- [Clerk Production readiness](docs/CLERK-PRODUCTION.md)
- [Clerk user migration design](docs/CLERK-MIGRATION.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Performance evidence](docs/PERFORMANCE.md)
- [Runbook](docs/RUNBOOK.md)
- [Accessibility](docs/ACCESSIBILITY.md)
- [Security policy](SECURITY.md)
- [Contributing](CONTRIBUTING.md)

## Assets, data and attribution

- The catalog contains 250 players. **224** supplied photographs are bundled.
  **21** supplied files are identical SVG placeholders and render an initials
  avatar instead of a broken image. **5** players have no supplied image.
- Photo rights, provenance and the career-statistics source are not verified.
  No player photo, statistic or asset was fabricated, scraped, purchased or
  deleted during this work.
- Team names and logos are used as nominative references in an unofficial
  simulation. No asset was rewritten or removed without owner approval.
- Not affiliated with, endorsed by or sponsored by the IPL, BCCI or any
  franchise.
- Licensing is pending owner approval. Production cutover, asset replacement
  and any statistics-data decision also require owner approval.
