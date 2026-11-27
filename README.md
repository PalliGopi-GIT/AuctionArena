# AuctionArena

Run a private multiplayer cricket auction with IPL players and franchises. Hosts choose a format and open bidding. Managers compete for players with a fixed purse while spectators follow the auction live. [Open AuctionArena](https://auctionarena.pages.dev/)

| Format | Players | Starting purse (lakh) | Squad |
| --- | ---: | ---: | ---: |
| Quick | 80 | 6,000 | 5 |
| Standard | 120 | 9,000 | 11 |
| Mega | 250 | 12,000 | 11 |

Room invitations, team claims, approved player sequences, bid history, squad budgets, results and player statistics are part of the application. The asset manifest identifies 224 supplied player photographs. Some catalog entries currently point to silhouette artwork. Photo rights and the career-statistics source await verification.

## Run locally

Use Node.js 22.15 or newer in the 22 series and npm. From the repository root:

```sh
npm ci
npm run dev:local
```

For authenticated development, configure Clerk and run `npm run dev:clerk`. Local test identities belong only in local development. [Clerk setup](docs/CLERK-SETUP.md)

## Engineering

React, Vite and TypeScript provide the client. Hono routes Worker requests to SQLite-backed Durable Objects. Each room owns its ordered auction transitions, timers and WebSocket broadcasts. A shared Directory maintains cross-room projections. [Architecture](docs/ARCHITECTURE.md)

Use `npm run typecheck`, `npm test`, `npm run test:local` and `npm run build` for local checks. Install the Playwright Chrome channel with `npx playwright install chrome` before running `npm run test:e2e` or `npm run test:a11y`. Run `npm run` for additional scripts.

The repository-cleanup baseline passed 333 core and 78 local tests. Its initial browser run had 69 passes, 20 failures and one skip. Production capacity is unverified. [Performance](docs/PERFORMANCE.md) ? [Deployment](docs/DEPLOYMENT.md) ? [Runbook](docs/RUNBOOK.md) ? [Accessibility](docs/ACCESSIBILITY.md)

Not affiliated with, endorsed by or sponsored by the IPL, BCCI or any franchise.

Licensing is pending owner approval.
