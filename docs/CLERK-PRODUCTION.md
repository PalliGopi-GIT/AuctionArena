# Clerk Production readiness

Status: **not configured, not deployed.** The public Pages site still runs the
Clerk **Development** instance (`quality-labrador-8216.clerk.accounts.dev`) with
a `pk_test_` publishable key. The production Worker is deliberately fail-closed:
`CLERK_ISSUER` is empty and the Worker rejects protected requests with `503`
when the issuer is missing, is not an exact HTTPS origin, or when
`ALLOWED_ORIGINS` is not set explicitly. This prevents `@clerk/backend` from
skipping issuer validation and silently accepting development sessions.

This document lists exactly what the owner must supply, what Clerk generates,
which values are public and which are secrets, and the checks that must pass
before a production auth cutover. Nothing here has been executed.

## Why Development cannot be reused

- Development instances use `pk_test_`/`sk_test_` keys, shared OAuth
  credentials, and `*.clerk.accounts.dev` hostnames.
- Production requires an **owned domain** and DNS control. `pages.dev` and
  `workers.dev` hostnames are not eligible.
- Production keys are `pk_live_`/`sk_live_`; they are not interchangeable with
  the development pair.
- The application verifies the Clerk issuer and an explicit
  `authorizedParties` list, so the issuer and allowed origins must match the
  deployed origin exactly.

## Owner inputs required

| Input                             | Why it is needed                                           | Notes                                                                                             |
| --------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| An owned registrable domain       | Clerk production frontend, account portal and email sender | Example shape only: `auctionarena.example`. The owner chooses it.                                 |
| DNS edit access                   | CNAME/TXT records for Clerk and email                      | Cloudflare DNS is fine, but Clerk CNAMEs must be **DNS only**, not proxied.                       |
| App hostname                      | Pages custom domain / Worker route                         | Must be an exact HTTPS origin for `ALLOWED_ORIGINS` and `authorizedParties`.                      |
| Google OAuth client ID + secret   | Production Google sign-in                                  | Create in Google Cloud Console for the production callback shown by Clerk.                        |
| Sender mailbox decision           | Verification and password-reset email                      | Clerk sends from the production domain.                                                           |
| User-migration decision           | Whether existing rooms/history must follow users           | If production starts empty, no migration is needed. See [CLERK-MIGRATION.md](CLERK-MIGRATION.md). |
| Explicit approval to spend/deploy | Production instance, DNS, Pages and Worker changes         | No production action is authorized by this document.                                              |

## Production instance creation (owner-run)

Create the instance from the Clerk Dashboard (**Development → Create production
instance**) or with the Clerk CLI. Cloning the development instance copies
settings but **not** SSO connections, integrations, paths, or users:

```sh
npx -y clerk@latest deploy --domain <owned-domain> --mode agent
npx -y clerk@latest deploy status --wait --mode agent
```

The CLI and Dashboard are owner actions because they create a billable
production resource and change DNS. Do not run them from an agent session
without explicit approval.

## DNS records

After the instance exists, open **Clerk Dashboard → Domains**. That page is the
only authoritative source for the record names, targets and per-instance
tokens. Clerk has used the following shapes; **copy the values shown in the
Dashboard rather than the examples below**, because DKIM and mail targets embed
instance-specific labels.

| Purpose                           | Typical record                   | Typical target                               | Proxy    |
| --------------------------------- | -------------------------------- | -------------------------------------------- | -------- |
| Frontend API (sessions, Clerk JS) | `clerk.<domain>` CNAME           | `frontend-api.clerk.services`                | DNS only |
| Account portal                    | `accounts.<domain>` CNAME        | `accounts.clerk.services`                    | DNS only |
| Return-path / bounce mail         | `clkmail.<domain>` CNAME         | Clerk-provided `mail.*.clerk.services` host  | DNS only |
| DKIM selector 1                   | `clk._domainkey.<domain>` CNAME  | Clerk-provided `dkim1.*.clerk.services` host | DNS only |
| DKIM selector 2                   | `clk2._domainkey.<domain>` CNAME | Clerk-provided `dkim2.*.clerk.services` host | DNS only |
| SPF / sender authorisation        | `send.<domain>` or root TXT      | Clerk-provided SPF value                     | n/a      |
| DMARC (recommended)               | `_dmarc.<domain>` TXT            | e.g. `v=DMARC1; p=none; rua=mailto:...`      | n/a      |

Rules that apply to every record:

- Set Clerk CNAMEs to **DNS only**. An orange-cloud proxy makes Clerk's DNS
  check fail.
- Do not guess DKIM or SPF values. They include account-specific tokens.
- Wait for propagation (Clerk allows up to 48 hours, usually minutes).
- Check the primary domain for CAA records that block Let's Encrypt or Google
  Trust Services before certificate issuance.
- After DNS validates, the Dashboard shows **Deploy certificates**. That action
  is part of the production cutover and needs owner approval.

## Keys, issuer and origins

### Public build value

`VITE_CLERK_PUBLISHABLE_KEY` is inlined into the browser bundle at build time.
For production it must be the production `pk_live_...` key. Build with:

```sh
npm run build:production
```

`scripts/build-production.mjs` rejects a `sk_` secret in the build environment
and `scripts/check-deploy-bundle.mjs` rejects a missing publishable key. A
production build must not be produced from `.env.local` development values.

### Worker secrets and variables

Set secrets with `wrangler secret put --env production <NAME>`; never commit
them or paste them into logs:

| Name               | Kind             | Value                                                                                                                                              |
| ------------------ | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CLERK_SECRET_KEY` | Secret           | Production `sk_live_...` key. Used for Backend API calls (rename, account deletion).                                                               |
| `CLERK_JWT_KEY`    | Secret, optional | Clerk PEM/JWKS verification key if not using the secret key for verification.                                                                      |
| `WS_TICKET_SECRET` | Secret           | At least 32 random bytes, unique to production. Signs short-lived WebSocket tickets.                                                               |
| `CLERK_ISSUER`     | Plain var        | The production Frontend API origin, e.g. `https://clerk.<domain>`. Must match the `iss` claim exactly.                                             |
| `ALLOWED_ORIGINS`  | Plain var        | Comma-separated exact HTTPS origins, e.g. `https://<app-host>`. Also used as `authorizedParties` for token verification and as the CORS allowlist. |

`CLERK_ISSUER` must be created from the **production** Frontend API hostname,
not a `*.clerk.accounts.dev` development host. The current
`wrangler.jsonc` production comment predates this; the value stays empty until
the real issuer exists.

### Pages

The static Pages project needs `VITE_CLERK_PUBLISHABLE_KEY` set to the same
production `pk_live_` key at build time, and the production API origin must be
routed to the Worker. A Pages-only deployment with a development key is a
public but non-production preview.

## Google OAuth

Production cannot use Clerk's shared development OAuth credentials.

1. In Google Cloud Console, create an OAuth 2.0 Client ID of type **Web
   application**.
2. Add the authorised JavaScript origin for the app host (e.g.
   `https://<app-host>`).
3. Add the authorised redirect URI shown by Clerk for the production instance.
   Clerk exposes the exact callback on the Google connection setup page; do not
   reuse the development `*.clerk.accounts.dev` callback.
4. Paste the client ID and secret into the Clerk production Google connection.
5. Sign in with a non-owner Google account in a private window and confirm the
   session reaches `/api/me`.

## Email

Production verification email comes from the owned domain. Clerk's setup
requires SPF and DKIM; DMARC is recommended and may be required by the
Dashboard. Keep a working mailbox behind the sender address. Clerk's guidance
prefers verification codes over links for Microsoft recipients.

The application does not send email itself; it relies on Clerk for
verification, password reset and account notifications.

## Webhooks (current limitation)

The **local Node runtime** exposes `POST /api/webhooks/clerk` and verifies it
with `CLERK_WEBHOOK_SIGNING_SECRET` plus an optional `CLERK_INSTANCE_ID`. The
**production Worker does not currently expose that route**. In the Worker,
account deletion is initiated in-app (`DELETE /api/me`), which calls the Clerk
Backend API directly, and display-name edits call the Backend API directly.

Consequences:

- A user who deletes their account from the Clerk Dashboard will not
  automatically anonymise their room data in the Worker.
- `user.created` / `user.updated` profile projection is not pushed to the local
  store from production.

If owner policy requires dashboard-initiated deletions to propagate, add a
signed webhook route to the Worker and set `CLERK_WEBHOOK_SIGNING_SECRET` before
launch. Until then, record this as a known production limitation rather than
assuming webhook coverage exists.

## Fail-closed checklist

Run these in order; stop on the first failure.

1. **Instance** — production instance exists, DNS shows all records valid, and
   certificates are deployed.
2. **Keys** — `pk_live_` is in the production bundle; `sk_live_` exists only as
   a Worker secret; no `sk_` value exists in the build environment.
3. **Issuer** - `CLERK_ISSUER` is set to the exact production Frontend API
   HTTPS origin. A missing, empty, HTTP or path-bearing value makes the Worker
   return `503 AUTH_NOT_CONFIGURED` for protected routes.
4. **Origins** - `ALLOWED_ORIGINS` is set explicitly to only exact HTTPS
   production origins; there is no localhost fallback, wildcards are rejected,
   and a foreign origin receives no CORS allow header.
5. **Verification** — an unauthenticated `/api/rooms` returns `401`; a valid
   production session reaches `/api/me`; a development-instance token is
   rejected.
6. **Google** — production OAuth credentials are in use and the callback
   returns to the production host.
7. **Email** — a real verification/reset email arrives from the owned domain
   with SPF and DKIM passing.
8. **Tickets** — `WS_TICKET_SECRET` is set and a WebSocket upgrade succeeds
   only with a fresh ticket.
9. **Deletion** — an approved test account can delete itself and the Clerk
   Backend API call succeeds; do not create production test users without
   owner approval.
10. **Rollback** — the previous Pages artifact, Worker version and
    `wrangler.jsonc` values are recorded so they can be restored together.

## Current blockers

- No owned domain or DNS access has been supplied.
- No production Clerk instance exists, so no `pk_live_`/`sk_live_` pair, issuer,
  DNS targets or OAuth callback exists yet.
- No production test user may be created without owner approval.
- Worker account-deletion webhooks are not implemented (see above).
- Production deploy and auth cutover require explicit owner approval.

Until all of these are resolved, the public site remains a Development-instance
preview and the production Worker remains undeployed and fail-closed.
