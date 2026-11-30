# Security policy

## Reporting a vulnerability

Report suspected vulnerabilities privately to the repository owner. Do not open
a public issue for a security problem.

Include:

- the affected commit or deployment;
- the impact and the component involved;
- sanitized reproduction steps;
- any relevant logs with tokens, invitation links, personal data and secrets
  removed.

Never post Clerk keys, session tokens, WebSocket tickets, room invitations or
personal data in an issue, pull request or log.

## Scope

The `main` branch and the current deployment receive security fixes. Older
commits and unmerged branches are not supported.

Testing must use local or owner-approved environments. Do not run load tests,
credential probes or exploitation attempts against staging or production
without explicit owner approval. Do not access another user's rooms or data.

## Deployment security

Production authentication is not configured. The Worker fails closed when the
Clerk issuer or allowed origins are missing or invalid. See
[Deployment](docs/DEPLOYMENT.md) and
[Clerk Production readiness](docs/CLERK-PRODUCTION.md) before changing
authentication or deployment settings.
