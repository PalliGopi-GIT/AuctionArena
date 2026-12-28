# Clerk setup

AuctionArena supports three identity modes. Keep them separate; never point a
production build at a development instance.

| Mode                    | How to run                         | Identity source                              | Use                                           |
| ----------------------- | ---------------------------------- | -------------------------------------------- | --------------------------------------------- |
| Local preview, no auth  | `npm run dev:local`                | Synthetic local identities                   | UI and auction work without Clerk             |
| Local Clerk development | `npm run dev:clerk`                | Development instance (`pk_test_`/`sk_test_`) | Real sign-in, sessions and WebSockets locally |
| Deployed staging        | `wrangler deploy --env staging`    | Development instance                         | Public preview and integration checks         |
| Production              | `wrangler deploy --env production` | Production instance (`pk_live_`/`sk_live_`)  | Not deployed; fail-closed until configured    |

Production and migration are separate owner-approved processes:

- [Clerk Production readiness](CLERK-PRODUCTION.md) — domain, DNS, keys, OAuth,
  email and the fail-closed checklist.
- [Clerk user migration design](CLERK-MIGRATION.md) — what must be rewritten or
  aliased if existing rooms and history must survive an instance change.

## Local development with Clerk

1. Select the existing **development** application in the Clerk Dashboard.
2. Copy the publishable and secret keys into `.env.local` (git-ignored). Use the
   names in [`.env.example`](../.env.example); never put a secret in a `VITE_*`
   variable.
3. Run:

   ```sh
   npm ci
   npm run dev:clerk
   ```

`dev:clerk` validates the key pair, derives `CLERK_ISSUER` from the publishable
key, refuses mismatched issuers, builds a preview bundle into `.data/`, and
starts the API and preview server on ports `3001` and `5173` by default.

Do not commit `.env.local`, paste keys into issues, or print them in logs.

## Environment variables

| Variable                       | Visibility                      | Purpose                                                                                                   |
| ------------------------------ | ------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `VITE_CLERK_PUBLISHABLE_KEY`   | Browser, inlined at build       | Initialises `ClerkProvider`                                                                               |
| `CLERK_SECRET_KEY`             | Server only                     | Clerk Backend API (rename, deletion) and token verification fallback                                      |
| `CLERK_JWT_KEY`                | Server only                     | Optional PEM key for networkless JWT verification                                                         |
| `CLERK_ISSUER`                 | Server                          | Expected `iss` claim; derived locally, required and must be an exact HTTPS origin in Workers              |
| `ALLOWED_ORIGINS`              | Server                          | Exact CORS origins and `authorizedParties`; must be set explicitly in Workers, with no localhost fallback |
| `WS_TICKET_SECRET`             | Server only                     | HMAC key for 30-second WebSocket tickets                                                                  |
| `CLERK_WEBHOOK_SIGNING_SECRET` | Server only, local Node runtime | Verifies `POST /api/webhooks/clerk`                                                                       |
| `CLERK_INSTANCE_ID`            | Server, optional                | Rejects webhooks from a different Clerk instance                                                          |

## Display names in session tokens

Clerk's default session token carries only identity/session claims (`sub`, `sid`,
`iss`, `azp`, `exp`, `iat`, `nbf`, `sts`, `fva`) — it has no `name`,
`first_name`, `last_name` or `username`. The Worker derives the player name from
the verified token claims only (`apps/api/src/clerk-auth.ts`), in this order:
`name` → `first_name` + `last_name` → `username` → `Auction fan`. If the
dashboard does not add a name claim, every Worker-authenticated player shows as
"Auction fan".

To give players their real name, add a **custom session claim** in the Clerk
Dashboard (Configure → Sessions → Customize session token):

```json
{
  "name": "{{user.full_name}}",
  "first_name": "{{user.first_name}}",
  "last_name": "{{user.last_name}}",
  "username": "{{user.username}}"
}
```

Any one of these is enough; the Worker uses the first non-empty value after
sanitising (control characters stripped, whitespace collapsed, 60 chars max).
`name` is preferred and, when present, is what a user sees. Because the first
non-empty claim wins, `name` must map to `full_name` only — never to email,
phone, metadata or another field. The local Node runtime additionally projects
profile names from the Clerk Backend API (cached 5 minutes), but the Worker reads
claims only — no per-request Clerk lookup or cache is performed there.

`username` is a user-chosen handle, so enabling it lets a player pick their
room display name without going through the app's rename validation; remove it
from the mapping above if only account names should be shown.

This is a dashboard setting, so applying it to staging/production is an
owner-approved step. Verify afterwards by signing in and calling `GET /api/me`:
the returned `user.name` must not be "Auction fan".

The Worker does **not** expose the webhook route; see the limitation in
[CLERK-PRODUCTION.md](CLERK-PRODUCTION.md).

## Verify a configuration

```sh
npm run typecheck
npm run test:auth
npm run check:deploy
```

`check:deploy` reads the built `dist/` bundle and fails if the publishable key
is missing or a secret leaked into the bundle. For a production-key build:

```sh
npm run build:production
npm run check:deploy
```

Then check the API contract:

- `GET /api/health` → `200`
- `GET /api/config` → `200`, `localDevAuth: false` in deployed environments
- `GET /api/rooms` without a bearer token → `401`
- A valid session reaches `GET /api/me`
- A token from a different issuer → `401 SESSION_EXPIRED`
- With no `CLERK_SECRET_KEY`/`CLERK_JWT_KEY`, protected routes → `503 AUTH_NOT_CONFIGURED`
- With a key but a missing/invalid `CLERK_ISSUER`, protected routes → `503 AUTH_NOT_CONFIGURED`
- With a valid issuer but no explicit `ALLOWED_ORIGINS`, protected routes → `503 AUTH_NOT_CONFIGURED`

## Common failures

| Symptom                                    | Likely cause                                                                                                                                       |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `503 AUTH_NOT_CONFIGURED`                  | Worker has no `CLERK_SECRET_KEY`/`CLERK_JWT_KEY`, `CLERK_ISSUER` is empty or not an exact HTTPS origin, or `ALLOWED_ORIGINS` is not set explicitly |
| `401 SESSION_EXPIRED` for every request    | `CLERK_ISSUER` does not match the token issuer, or the key pair is from another instance                                                           |
| `503 CONFIGURATION_ERROR`                  | `ALLOWED_ORIGINS` is empty or contains a non-origin value                                                                                          |
| Sign-in modal says Clerk is not configured | Bundle was built without `VITE_CLERK_PUBLISHABLE_KEY`                                                                                              |
| CORS failure from the app origin           | Origin missing from `ALLOWED_ORIGINS`                                                                                                              |
| WebSocket upgrade rejected                 | Missing/expired ticket or `WS_TICKET_SECRET` mismatch                                                                                              |

Local test identities exist only in local development. They are never valid in
staging or production, and production test users must not be created without
owner approval.
