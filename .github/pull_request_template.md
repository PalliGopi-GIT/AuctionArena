## Summary

Describe the user-visible behaviour and the affected components.

## Change type

- [ ] Auction rule or engine change
- [ ] Persistence, Durable Object or migration change
- [ ] Authentication, security or deployment change
- [ ] Client or accessibility change
- [ ] Documentation or tooling only

## Verification

List the checks run and any failures. For auction changes, describe deadline,
budget, stale-version and persisted-state coverage.

## Deployment impact

State whether this changes Worker configuration, authentication, storage,
migrations, static assets or the public preview. Deployment and production auth
changes require owner approval.

## Checklist

- [ ] Tests cover the changed behaviour
- [ ] No credentials, private data or generated evidence are included
- [ ] Documentation is updated where behaviour or operations changed
- [ ] Known failures and limitations are described honestly
