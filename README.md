# AuctionArena

[![Verify](https://github.com/PalliGopi-GIT/AuctionArena/actions/workflows/ci.yml/badge.svg)](https://github.com/PalliGopi-GIT/AuctionArena/actions/workflows/ci.yml)

AuctionArena is a multiplayer cricket auction simulator built around IPL-style
player pools. A host creates a private room, managers claim franchises and bid
with a fixed purse, and spectators follow the auction live. A
server-authoritative TypeScript engine validates every bid, deadline and
settlement; the browser never decides the outcome.

**Public preview:** <https://auctionarena.pages.dev/>

> **Preview, not a production launch.** The public site runs an older bundle
> with Clerk's Development instance and a `pk_test_` key. The production Worker
> is undeployed and deliberately fails closed. Production authentication is
> waiting for an owned domain. See
> [Deployment and authentication status](#deployment-and-authentication-status).

## Features

- Private rooms with invitation links, franchise claiming and host-approved
  player order.
- Server-authoritative bidding: budget, squad size, overseas composition, the
  current lot and the remaining deadline are revalidated on every action.
- Idempotent action IDs for safe retries and expected state versions for stale
  snapshots.
- An independent crypto-random lot sequence per room, so rooms sharing a mode
  do not approve the same order.
- Live WebSocket snapshots, reconnect recovery, pause/resume and automatic
  settlement driven by Durable Object alarms.
- Results, squad summaries, budgets, replay history, room archives and account
  export/deletion.
- Desktop and mobile layouts with keyboard navigation, focus handling and axe
  accessibility checks.

## Auction modes

| Format   | Players | Starting purse (lakh) | Squad |
| -------- | ------: | --------------------: | ----: |
| Quick    |      80 |                 6,000 |     5 |
| Standard |     120 |                 9,000 |    11 |
| Mega     |     250 |                12,000 |    11 |

Quick requires exactly three Indian and two overseas players. Standard and Mega
require at least seven Indian and at most four overseas players. Squads must
stay within the purse and the mode's composition rules.

## Technology stack

| Layer          | Technology                                                              |
| -------------- | ----------------------------------------------------------------------- |
| Client         | React 19, TypeScript, Vite 6, Tailwind CSS 4, Clerk React               |
| API            | Hono, Node adapter for local development, Cloudflare Workers            |
| Room state     | SQLite-backed Durable Objects, hibernating WebSockets, Durable alarms   |
| Validation     | Zod schemas shared by client, Node and Worker code                      |
| Authentication | Clerk sessions, short-lived WebSocket tickets, explicit allowed origins |
| Testing        | Vitest, Playwright, axe-core                                            |
| Tooling        | npm, ESLint, Prettier, Wrangler                                         |

## Architecture

```mermaid
flowchart LR
  Browser["Browser<br/>React + Clerk"] -->|"HTTPS actions"| Worker["Cloudflare Worker<br/>Hono API"]
  Browser <-->|"Hibernating WebSocket"| Worker
  Worker -->|"session verification"| Clerk["Clerk"]
  Worker --> Room["Room Durable Object<br/>SQLite state, receipts, alarms"]
  Worker --> Directory["Directory Durable Object<br/>room index, archives, deletions"]
  Worker --> Assets["Static client<br/>Pages / ASSETS binding"]
```

Each room is a single-writer Durable Object. Actions arrive over HTTP, are
checked against the current version and action receipt, then commit room state
and the receipt in one SQLite transaction. Snapshots are broadcast over
hibernating WebSockets. Alarms perform deadline-driven transitions such as
settlement even when no client is connected. The Directory object keeps
cross-room projections, archives and deletion records; it does not own auction
state.

The local Node adapter implements the same engine and storage contracts for
development and browser tests. It is not a second production runtime. More
detail is in [Architecture](docs/ARCHITECTURE.md).

## Repository layout

| Path                    | Purpose                                                    |
| ----------------------- | ---------------------------------------------------------- |
| `apps/web`              | React client and styles                                    |
| `apps/api`              | Hono API, Node adapter and Cloudflare Worker entry         |
| `apps/realtime`         | Local realtime store used by development and browser tests |
| `packages/engine`       | Auction rules and state transitions                        |
| `packages/room-runtime` | Room persistence, receipts and replay history              |
| `packages/directory`    | Cross-room projections, archives and deletion records      |
| `packages/storage`      | Storage ports and SQLite adapters                          |
| `packages/catalog`      | Player, team and asset metadata                            |
| `packages/shared`       | Domain schemas, settings rules and shared contracts        |
| `scripts`               | Development, build, benchmark and deployment preflights    |
| `tests`                 | Core, local integration, Worker and browser suites         |

## Local development

Use Node.js 22.15 or newer in the 22 series and npm.

```sh
npm ci
npm run dev:local
```

`dev:local` starts the API and Vite on `127.0.0.1` with synthetic local
identities and does not contact Clerk. The Vite URL is printed in the terminal
(`http://127.0.0.1:5173` by default).

For real sign-in, configure the Clerk Development instance and run:

```sh
npm run dev:clerk
```

Copy `.env.example` to `.env.local` and fill in the development keys. Never put
a Clerk secret in a `VITE_*` variable. See [Clerk setup](docs/CLERK-SETUP.md).

## Tests and verification

```sh
npm run format:check
npm run lint
npm run typecheck
npm test                  # core engine, storage, Worker and security tests
npm run test:local        # local integration suite
npm run test:auth         # Clerk authentication suite
npm run build
npm run check:deploy
npm run check:staging -- --config-only
```

Browser tests need the Playwright Chrome channel once:

```sh
npx playwright install chrome
npm run test:e2e
npm run test:a11y
```

Latest verified results on 24 December 2026:

| Check                       | Result                                                    |
| --------------------------- | --------------------------------------------------------- |
| Core suite                  | **374/374** tests across 32 files                         |
| Local integration           | **78/78** tests                                           |
| Authentication              | **21/21** tests                                           |
| Worker entry regression     | **23/23** tests                                           |
| Accessibility               | **4/4** tests                                             |
| Full browser suite          | **90 passed, 1 failed, 1 skipped** (32.0 min)             |
| Isolated browser retry      | Failed mobile spectator test passed **1/1**               |
| Format, typecheck, lint     | Pass; lint reports 0 errors and 11 React-hook warnings    |
| Build and deployment checks | Pass; `check:deploy` and `check:staging --config-only` ok |
| Production dependency audit | **0** reported vulnerabilities                            |

The browser suite runs one worker with no retries. The single failure in this
run was the mobile "late invited spectator is denied when spectators are
disabled" test, which showed the join form rejecting its input instead of the
room returning `ROOM_NOT_FOUND`; it passed on isolated rerun. That matches the
intermittent mobile join-flow flake seen in earlier runs, not an auction state
mismatch.

Generated evidence is written to `docs/reports/evidence/`, which is git-ignored.

## Performance

The highest local benchmark reached **1,000 simulated users across 50 rooms**
on 19 November 2026 using local `wrangler dev`/workerd over loopback:

| Metric                                 | Result        |
| -------------------------------------- | ------------- |
| Accepted bids                          | **400/400**   |
| HTTP, network and socket errors        | **0**         |
| Rooms settled and SQLite checks passed | **50/50**     |
| Bid acknowledgement p95                | **1,549 ms**  |
| Broadcast p95                          | **1,215 ms**  |
| Ping p95                               | **475 ms**    |
| workerd peak working set               | **1,548 MiB** |

A 500-user/25-room run recorded bid-ack p95 565 ms, broadcast p95 430 ms and
ping p95 125 ms. These are local scheduling and correctness measurements, not
Cloudflare production capacity. The benchmark predates the final version-guard,
presence-event and ordering-seed changes, so it is not a benchmark of the exact
current tree. Cloudflare routing, TLS, cold starts, multi-colo placement and
cost are not measured. See [Performance evidence](docs/PERFORMANCE.md).

## Deployment and authentication status

| Surface              | Current state                                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Public Pages preview | Live at `auctionarena.pages.dev` with an older bundle, Clerk Development (`pk_test_`) and platform-default headers                               |
| Repository HEAD      | Current code on `fix/code-review-phase1`: fail-closed Worker auth, shared security headers, corrected catalog metadata, state and ordering fixes |
| Staging Worker       | Live with Clerk Development for integration checks                                                                                               |
| Production Worker    | Not deployed; `CLERK_ISSUER` is empty and protected routes return `503 AUTH_NOT_CONFIGURED`                                                      |

The public preview does **not** include the current local changes. Refreshing
Pages is a separate owner-approved deployment. Production remains blocked until
the owner supplies an owned domain with DNS control; `pages.dev` and
`workers.dev` hostnames are not eligible for a Clerk production instance.
Before cutover, the production Clerk issuer, allowed origins, Worker secrets and
`pk_live_` Pages build must all be configured together.

No deployment, DNS change, domain purchase, auth migration or user migration
has been performed. See [Deployment](docs/DEPLOYMENT.md) and
[Clerk Production readiness](docs/CLERK-PRODUCTION.md).

## Known limitations

- Production capacity is unverified. All performance figures are local
  loopback measurements.
- The public beta uses Clerk Development; production auth is blocked on an
  owned domain and DNS access.
- The deployed Pages bundle predates the current branch.
- The Worker has no Clerk webhook route, so Dashboard-initiated account
  deletions do not propagate to Worker room data.
- The catalog includes 224 bundled player photos, 21 identical SVG placeholders
  classified as unconverted and 5 players without images. Photo rights,
  provenance and career-statistics sources are unverified.
- The Content Security Policy intentionally does not restrict script or style
  sources because Clerk and Google Fonts require broader loading; tightening it
  needs a tested nonce or hash design.
- The browser suite has an intermittent mobile join-flow flake under the
  single-worker local setup, documented above.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Performance evidence](docs/PERFORMANCE.md)
- [Clerk setup](docs/CLERK-SETUP.md)
- [Clerk Production readiness](docs/CLERK-PRODUCTION.md)
- [Clerk user migration design](docs/CLERK-MIGRATION.md)
- [Runbook](docs/RUNBOOK.md)
- [Accessibility](docs/ACCESSIBILITY.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Changelog](CHANGELOG.md)

## Assets and attribution

- The catalog contains 250 players. Team names and logos are used as nominative
  references in an unofficial simulation.
- No IPL, BCCI or franchise endorsement is claimed or implied. AuctionArena is
  not affiliated with, endorsed by or sponsored by the Indian Premier League,
  the BCCI or any franchise.
- Team marks, player photographs and statistics remain the property of their
  respective owners. Their presence here does not grant reuse rights.
- No player photo, statistic or asset was fabricated, scraped, purchased or
  deleted during this work. Asset replacement requires owner approval.

## License

No open-source license has been granted. The source is public for review, and
reuse requires the repository owner's permission. Third-party IPL names, logos,
photographs and statistics are not covered by any project license.
