# Architecture

AuctionArena separates the public client, the request edge and the single writer
for each auction. The production target is Cloudflare; the local Node adapter
implements the same contracts for development and tests.

```mermaid
flowchart TB
  Browser["React client"] -->|"HTTPS actions"| Worker["Cloudflare Worker<br/>Hono + Clerk verification"]
  Browser <-->|"Hibernating WebSocket"| Worker
  Worker -->|"room code"| Room["Room Durable Object<br/>single writer"]
  Worker -->|"projection"| Directory["Directory Durable Object"]
  Worker -->|"static files"| Assets["Pages / ASSETS binding"]
  Room -->|"SQLite transaction"| RoomState[("Room state<br/>receipts<br/>history")]
  Room -->|"alarm"| Room
  Directory -->|"SQLite projection"| DirectoryState[("Room index<br/>archives<br/>deletions")]
```

## Components

| Component                | Responsibility                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| React client             | Renders the catalog, room, live lot, squads and results; sends actions and consumes snapshots    |
| Worker                   | Applies origin policy, verifies Clerk sessions, routes API requests and upgrades WebSockets      |
| Room Durable Object      | Owns one auction, validates actions, commits state and receipts, schedules alarms and broadcasts |
| Directory Durable Object | Maintains the cross-room list, archives and deletion records; never owns auction authority       |
| Shared engine            | Pure TypeScript rules for bids, budgets, squads, deadlines, settlement and results               |
| Storage ports            | SQLite adapters used by Durable Objects and the local Node runtime                               |
| Local Node adapter       | Runs the same engine and storage contracts without Cloudflare for development and browser tests  |

## Write path

1. The client sends an action with an action ID and the state version it last
   observed.
2. The Worker checks the origin and the Clerk session, then forwards the action
   to the room named by the request.
3. The Room Durable Object rejects a stale expected version or a reused action
   ID before applying anything.
4. The shared engine validates the transition against the current lot, budget,
   squad size, nationality composition and deadline.
5. One SQLite transaction commits the new room state and the action receipt.
6. Connected clients receive the resulting snapshot. A retry of the same action
   ID returns the recorded result rather than applying the action twice.

Presence-only join and leave events advance replay history but do not change the
bid guard. `stateVersion` tracks bid-relevant state separately from the replay
`version`, so a presence event cannot invalidate an otherwise current bid.

## Time and settlement

A new lot starts with at least 15 seconds. An accepted bid must leave at least
10 seconds on the same server clock; when `lateExtension` is enabled (the
default) a bid inside the final 10 seconds resets the deadline to 10 seconds,
and when it is disabled the deadline is left unchanged. A retried or rejected
bid leaves the existing deadline intact. Durable Object alarms check the
persisted deadline before settling, so a browser countdown is never the
authority. After a runtime
restart without the host socket, the room holds the remaining time until the
host reconnects and resumes.

## Ordering

Each new room receives a crypto-random ordering seed for its plan. The mode's
player pool stays fixed, but rooms with the same settings approve different lot
sequences. A plan without a seed is treated as a legacy plan and remains
deterministic.

## Reconnection and hibernation

WebSockets hibernate when idle and resume from persisted state. A client that
reconnects receives the authoritative snapshot and can retry an action with its
original ID. WebSocket upgrades use a short-lived ticket rather than a long-lived
session token in the URL.

## Directory and deletion

The Directory Durable Object projects room membership for cross-room views,
stores archives and records deletions. Room authority remains in the owning Room
Durable Object. Account and room deletion paths reject stale assertions before
mutating persisted data.

## Failure behaviour

The Worker fails closed when authentication is not configured: a missing,
empty, HTTP or path-bearing `CLERK_ISSUER`, or an absent explicit
`ALLOWED_ORIGINS`, returns `503 AUTH_NOT_CONFIGURED` for protected routes. This
prevents a deployed Worker from silently accepting development-instance
sessions. Security headers are applied by shared code and passed through
unchanged on WebSocket `101` responses.

The local Worker restart test exercises an extended bid through SQLite recovery,
host resume and a single settlement. Deployment and rollback procedures are in
[DEPLOYMENT.md](DEPLOYMENT.md); performance evidence and its limits are in
[PERFORMANCE.md](PERFORMANCE.md).
