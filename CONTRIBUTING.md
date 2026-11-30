# Contributing

## Prerequisites

- Node.js 22.15 or newer in the 22 series
- npm
- Git

## Workflow

1. Create a focused branch from `main`.
2. Install dependencies with `npm ci`.
3. Make the smallest change that solves the problem.
4. Add or update tests for auction rules, persistence, authentication or
   deployment behaviour.
5. Run the relevant checks before opening a pull request.

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:local
```

Changes that affect the Worker, authentication or deployment configuration
should also run:

```sh
npm run build
npm run check:deploy
npm run check:staging -- --config-only
```

Browser changes should run `npm run test:e2e` and `npm run test:a11y` after
`npx playwright install chrome`. Use isolated test rooms and preserve the
screenshot baselines unless a visual change has been approved.

## Pull requests

Describe the user-visible behaviour, the affected components and the checks you
ran. List known failures honestly. For auction changes, include deadline, budget,
stale-version and persisted-state coverage.

Do not commit credentials, `.env.local`, private data, generated reports, local
state or test artifacts. Do not force-push shared branches. Deployment, DNS,
domain and production authentication changes require explicit owner approval.

To omit the bulk formatting revisions from local blame output:

```sh
git config blame.ignoreRevsFile .git-blame-ignore-revs
```

## Style

Prettier and ESLint define the formatting and lint rules. Keep TypeScript
strict, prefer the shared schemas over duplicate validation, and keep the engine
free of transport or storage concerns.
