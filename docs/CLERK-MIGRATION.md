# Clerk user migration design

Status: **design only, not executed.** Production has not been deployed and its
storage is empty. If the owner accepts an empty production launch, **no user
migration is required**. This document exists only for the case where existing
development/staging rooms, history and memberships must remain reachable after
the production auth cutover.

Related: [CLERK-PRODUCTION.md](CLERK-PRODUCTION.md).

## The problem

Clerk user IDs (`user_...`) are scoped to an instance. Importing a user into a
different instance mints a **new** `user_...` ID. The old ID can be preserved as
the user's `external_id`, but application data keyed by the old ID does not
follow automatically.

The application stores Clerk IDs in several independent places. A migration is
only complete when every one of them is accounted for.

## Persisted Clerk-ID inventory

### Room Durable Object (one SQLite database per room)

| Table / field | Shape | What it controls |
| --- | --- | --- |
| `room_state.data` → `room.hostId` | one ID | Room ownership and host-only actions |
| `room_state.data` → `room.members[].id` | list | Who can open the room |
| `room_state.data` → `room.teams[].ownerId` | list, nullable | Team ownership and bidding rights |
| `room_state.data` → `room.blockedUserIds[]` | list | Removed members who must not rejoin |
| `room_state.data` → `room.plan.approvedBy` | one ID | Audit trail on the approved plan |
| `room_events.data` → `actorId` | per event, optional | History attribution |
| `room_receipts.id` | `<userId>:<actionId>` | Idempotent action replay |
| `room_directory_outbox.payload` | JSON snapshot + `participants[]` | Pending directory projection |
| Hibernating WebSocket attachments | `{ userId, name }` | Live presence only; not durable SQLite |

`room_state.data` does **not** contain history or receipts; they are separate
tables. `room.planDraft`, `room.players`, `room.upcoming`, `room.planSummary`
and `room.recall*` contain player IDs, not user IDs.

### Directory Durable Object (single global database)

| Table / column | What it controls |
| --- | --- |
| `dir_rooms.host_id` | Host badge and role in room discovery |
| `dir_memberships.user_id` | "My auctions" listing and host/member role |
| `dir_participants.user_id` | Deletion reach for former members and history authors |
| `dir_archive_members.user_id` | Who may read a completed-room archive |
| `dir_deletion_jobs.user_id` | Pending provider-deletion job |
| `dir_deleted_users.user_id` | Tombstone that blocks access after deletion |
| `dir_archives.payload` | Privacy-minimised results; **no user IDs** |

### Local Node JSON store (`DATA_FILE`, used only by the local runtime)

| Field | Shape | What it controls |
| --- | --- | --- |
| `rooms.<code>.room.hostId` | one ID | Local room ownership |
| `rooms.<code>.room.members[].id` | list | Local membership |
| `rooms.<code>.room.teams[].ownerId` | list | Local team ownership |
| `rooms.<code>.room.blockedUserIds[]` | list | Local block list |
| `rooms.<code>.room.history[].actorId` | per event | Local history attribution |
| `rooms.<code>.room.plan.approvedBy` | one ID | Local plan audit trail |
| `rooms.<code>.receipts` | `<userId>:<actionId>` keys | Local idempotency |
| `profiles` | map keyed by user ID | Display-name projection |
| `sessions[].user.id` | one ID per session | Local bearer sessions |
| `deletions` | key `sha256(userId)` | Deletion job index |
| `deletions.<key>.subject` | raw ID until completion | Provider deletion target |

### Clerk side

| Field | Meaning |
| --- | --- |
| source `user.id` | Development ID, e.g. `user_...` |
| destination `user.id` | New production ID, never equal to the source |
| destination `external_id` | Source ID, used to build the old → new mapping |
| password digest / TOTP secret / backup codes | Not returned by the Clerk API; only a Dashboard CSV export preserves them |

## Two migration strategies

### Option A — identity alias (recommended when history must be preserved)

Keep every stored ID unchanged and add a durable alias table in the Directory
Durable Object:

```sql
CREATE TABLE IF NOT EXISTS dir_identity_aliases (
  provider_user_id  TEXT PRIMARY KEY,  -- new production Clerk ID
  canonical_user_id TEXT NOT NULL,     -- old ID already present in room data
  source            TEXT NOT NULL,     -- e.g. 'clerk-dev-2026-11'
  created_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS dir_identity_aliases_canonical
  ON dir_identity_aliases(canonical_user_id);
```

After token verification, the Worker resolves:

```text
provider subject (new Clerk ID)
  → dir_identity_aliases.canonical_user_id (old ID)
  → all room/directory operations use the canonical ID
```

The authenticated **provider subject must be kept separately** for Clerk Backend
API calls (rename, account deletion), because those APIs only know the new ID.
The current `WorkerVariables` carries only `user`; this option therefore needs
a small, tested code change before it can be used.

Advantages: no room rewrite, no risk of corrupting financial/history JSON,
reversible by deleting alias rows. Disadvantage: dual-ID handling is permanent
and every future identity lookup must resolve the alias.

### Option B — rewrite stored IDs (clean cut)

Replace every old ID with the new production ID in all surfaces listed above.
This is irreversible without a backup and touches every room database and the
global directory. Use only if the owner requires stored IDs to equal production
Clerk IDs and accepts a maintenance window.

Recommended implementation shape:

- A one-off migration module with `dryRun` and `apply` modes, reading the old →
  new map from a local file that is never committed.
- Per-room transaction: parse `room_state.data`, rewrite the five JSON fields,
  rewrite `room_events.data.actorId`, rewrite `room_receipts.id` prefixes,
  rewrite `room_directory_outbox.payload`; write all rows in one SQL
  transaction; verify row counts before commit.
- Directory transaction: rewrite the six `dir_*` user columns in one
  transaction.
- Idempotent: a second run with the same map must produce zero changes.
- Abort on any unknown ID, duplicate target, or malformed JSON. Never
  "best effort" a partial room.

## Preconditions

1. Owner explicitly approves the migration and the production instance.
2. Production Clerk instance exists and DNS/keys are verified.
3. **Production is not serving traffic yet.** Migrating before the first
   production deploy avoids a live maintenance window and concurrent writes.
4. All writes to the source environment are stopped; local API processes are
   stopped and the lock file is released.
5. A mapping file exists with columns `old_user_id,email,external_id` and is
   stored outside the repository.
6. Fixtures `139DCB` and `19B480` and all evidence are preserved.
7. No secret, JWT, API key or personal data is printed to logs or committed.

## Backup before any apply

- **Local runtime:** stop the API, copy `DATA_FILE` byte-for-byte, record its
  SHA-256, and keep the copy outside the repository.
- **Room Durable Objects:** record the Cloudflare restore point / Durable Object
  SQLite backup available on the account, then take a logical read-only export
  of every room (`room_state`, `room_events`, `room_receipts`,
  `room_directory_outbox`). A logical export is required even when platform
  backup exists, because it proves what the migration actually saw.
- **Directory Durable Object:** export every `dir_*` table, including
  `dir_deleted_users` and `dir_deletion_jobs`.
- **Clerk:** do not delete the development instance. Keep the Dashboard CSV
  export (needed to preserve passwords/TOTP) and a user-ID-only export for
  reconciliation.

A backup that has not been restored into a scratch environment is not a tested
backup. Restore at least one room and the directory into a local scratch
environment before applying to production.

## Import users into production

Two Clerk paths, with different trade-offs:

| Path | Preserves passwords/TOTP | Preserves old ID as `external_id` | Notes |
| --- | --- | --- | --- |
| Clerk Dashboard CSV import | Yes | Confirm in the import preview | Preferred when users must keep their credentials |
| `clerk migrate` CLI | No; users reset passwords | Yes | Imports identifiers, names, metadata, signup dates |

Do not run both against the same users. Record which path was used, the import
job ID, and the resulting count. Wait until the import is complete before
building the mapping.

Build the map from the destination instance:

```text
for each imported production user:
  old_id = user.external_id
  new_id = user.id
  require old_id is present and not already mapped
  require new_id is unique
```

If a destination user has no `external_id`, stop: that user was not imported by
this migration and must be handled explicitly.

## Dry-run checks

Run every check before writing:

- Count distinct app-side IDs across all surfaces and compare with mapped IDs.
- Every ID is either mapped or is an anonymised tombstone
  (`deleted_` + 64 hex characters). Unknown IDs abort the run.
- No two old IDs map to one new ID; no new ID equals an existing production ID
  outside the import.
- Every room has a mapped `hostId`. If a host cannot be mapped, the room is
  reported and the run stops; do not silently orphan a room.
- Every `teams[].ownerId` is either `null`, mapped, or points at a blocked/
  deleted user. Report counts.
- Every `history[].actorId` is mapped or anonymised.
- Every receipt prefix maps to a known member or former participant. Receipts
  for unknown IDs are reported, not deleted.
- `dir_deleted_users` tombstones are not resurrected. A deleted source user must
  not be imported as an active production user.
- Pending `dir_deletion_jobs` are resolved against the **development** instance
  before export, or explicitly rewritten to the new ID and completed against
  production. Never leave a job pointing at an ID that cannot be deleted.
- Room count, directory room count, membership count, participant count and
  archive-member count are recorded before and after.

Record the dry-run report with the date, commit and environment. It must not
contain emails or raw IDs in a public artifact.

## Apply

With production still offline:

1. Import users (Dashboard CSV preferred).
2. Build and checksum the mapping file.
3. Apply Option A alias rows, or Option B rewrites.
4. Verify each transaction committed and row counts changed as predicted.
5. Re-run the dry-run in verify mode; it must report zero changes pending.
6. Start the production Worker with real issuer/origins, but keep public access
   gated until smoke checks pass.

## Reconciliation

Minimum checks after apply, using a real migrated host and a real migrated
member (owner-approved accounts only):

- `/api/me` returns the expected room list and role.
- Opening the room succeeds for host, member and spectator rules.
- Host-only actions remain host-only; a non-host cannot approve a plan or end
  the auction.
- Team ownership still allows bidding; a blocked user still cannot rejoin.
- History shows the correct actor names for old events.
- Replaying an old action ID returns the original receipt instead of applying a
  second time.
- Directory counts match the pre-migration export.
- Deleted users remain deleted and cannot sign in to old rooms.
- A completed-room archive is readable only by its mapped members.

If any check fails, stop and roll back rather than patching individual rows.

## Rollback

| Strategy | Rollback |
| --- | --- |
| Option A alias | Delete the inserted `dir_identity_aliases` rows. Stored room data was never changed. Users lose access until remapped. |
| Option B rewrite | Restore the per-room logical exports and the directory export, or the platform restore point. There is no safe reverse map unless one was generated and verified. |

Clerk-side rollback is limited: deleting imported production users is
destructive and needs owner approval. Keep the development instance and its
users intact until the production environment passes reconciliation and a
stabilisation period.

## Explicit non-goals

- No user deletion, password reset or destructive Clerk operation.
- No change to room codes, invite hashes, auction history, bids, results or
  archives other than identity fields.
- No migration of live WebSocket attachments; sessions are expected to end at
  cutover.
- No automatic migration of dashboard-initiated deletions until a Worker
  webhook route exists (see [CLERK-PRODUCTION.md](CLERK-PRODUCTION.md)).
