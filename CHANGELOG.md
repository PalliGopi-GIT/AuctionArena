# Changelog

## Unreleased

- Derive Worker display names from verified Clerk session claims (`name`, then
  `first_name` + `last_name`, then `username`, else "Auction fan") and document
  the required Clerk custom session claim.
- Honour the `lateExtension` setting on late bids; show it as Off in the room
  rules and plan review when disabled.
- Require an approved auction plan for the host-only CSV export in both the
  local server and the Worker, and add a host-only Download CSV button.
- Removed superseded infrastructure and archived historical engineering material.
- Isolated browser-test builds from deployable bundles.
- Retained the Windows Durable Object persistence path-length guard and local benchmark tooling.
- Give every new lot at least 15 seconds and reset the deadline to ten seconds for each accepted late bid.
- Keep the bid action in view alongside player statistics on both mobile and desktop.
- Stop presence-only join/leave events from invalidating otherwise current bid actions by tracking `stateVersion` separately from replay `version`.
- Generate a crypto-random per-room plan ordering seed so two rooms with the same mode and player pool do not approve the same lot sequence.
- Restrict the `LOCAL DEVELOPMENT BUILD` banner to local identity mode; the global footer keeps the virtual-money notice.
- Add a shared security-header policy to Worker and Node responses, plus `public/_headers` for the Pages artifact.
- Fail closed in the Worker when the real Clerk verifier has a missing, empty, HTTP or path-bearing `CLERK_ISSUER`, or no explicit `ALLOWED_ORIGINS`; `@clerk/backend` otherwise skips issuer validation.
- Align the catalog with the asset manifest: 224 bundled photos, 21 SVG placeholders marked `unconverted`, 5 missing photos; no asset was changed.
- Upgrade `@hono/node-server` to `2.1.11`; the production dependency audit reports zero vulnerabilities.
- Add Clerk Production and user-migration guides, and refresh deployment and performance documentation.
- Remove internal release records from the published tree and keep them in the ignored local archive.
- Replace a machine-specific Windows path in the Durable Object path test with a generic fixture.
- Remove obsolete AWS environment variables from the example configuration.
