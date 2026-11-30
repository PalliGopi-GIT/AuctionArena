# Performance evidence

**Production capacity is unverified.** Every number below is a local
`workerd`/`wrangler dev` measurement over loopback. None includes Cloudflare
routing, internet latency, a real browser, TLS, cold starts or cost.

## Latest local smoke (10 clients)

The most recent timer/recovery smoke ran one Quick room with ten connected
clients in local workerd. All eight scripted bids were accepted, the race
produced one expected conflict, and all 90 expected version deliveries were
observed. Bid acknowledgement p95 was **98 ms**, broadcast p95 **88 ms** and
ping p95 **80 ms**. The persisted room passed its SQLite integrity check.

This is a correctness smoke, not a capacity result.

## Historical local load test (19 November 2026)

Source: a local archived report and evidence retained outside version control
(`docs/reports/evidence/AUCTIONARENA-LOAD-TEST/`).

| Item                              | Value                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------ |
| Runtime                           | local `wrangler dev` 4.162.0 / workerd                                         |
| Node                              | 22.23.2                                                                        |
| OS / CPU / RAM                    | Windows 11 Home 10.0.26300; Intel Core 5 210H (8 cores / 12 threads); 15.7 GiB |
| Network                           | loopback only                                                                  |
| Highest verified zero-error level | **1,000 users / 50 rooms**                                                     |
| Bids                              | 400/400 accepted                                                               |
| Errors                            | 0 HTTP 5xx, 0 network, 0 socket, 0 early closes, 0 missing broadcasts          |
| Rooms                             | all 50 settled; all 50 passed SQLite integrity                                 |
| Bid acknowledgement p95           | **1,549 ms**                                                                   |
| Broadcast p95                     | **1,215 ms**                                                                   |
| Ping p95                          | **475 ms**                                                                     |
| workerd peak working set          | **1,548 MiB**                                                                  |
| workerd CPU                       | 62.89 s                                                                        |

The same report recorded a sub-second operating point at **500 users / 25
rooms**: bid-ack p95 565 ms, broadcast p95 430 ms and ping p95 125 ms. The
1,000-user level passed the report's latency targets but is not a sub-second
operating point.

Legal layout constraint: a room caps at 20 members and spectators count toward
the cap. The tested layouts were 100/5, 250/13, 500/25 and 1,000/50. Requested
layouts such as 1,000/20 and a 500-member single room are not legal in this
application.

### What this does and does not prove

- It proves the real Worker, room Durable Object, WebSocket delivery, receipts
  and SQLite persistence worked together at that load on that host.
- It does not prove Cloudflare production capacity, multi-colo behaviour,
  durable-object placement, storage limits, egress cost or browser
  performance.
- The hardening changes altered version guards, presence events and plan ordering
  seeds. Those paths are covered by targeted tests, but the load test predates
  them; do not present the numbers as a benchmark of the exact final tree.

## Historical 500-room investigation

A separate archived study targeted 500 active rooms with ten clients each.
Its strict runs passed **2,000 users across 200 rooms on two independent local
runtimes**; a single runtime passed 1,000 users/100 rooms but missed the
latency gates at 2,000/200. The 3,000-user attempt stopped on the host's
free-memory guard during setup. Those results are retained in git-ignored local
evidence (`docs/reports/evidence/500-ROOM-STRICT/`). They are engineering
evidence about local scheduling and storage, not a production capacity claim.

## How to compare future runs

Preserve all of the following or the comparison is meaningless:

- room size, team count, purse, squad limits and timer settings;
- action rate, bid pattern, race pattern and steady-state window;
- room count and users per room;
- transport and compression settings;
- whether one or multiple runtimes/generators were used;
- p50/p95/p99, not averages alone;
- disconnects, action errors, expected versus observed deliveries and SQLite
  integrity;
- host CPU, RAM and runtime versions.

Single-runtime and multi-runtime results must stay separate. A multi-runtime
pass does not establish single-runtime capacity, and a loopback pass does not
establish internet capacity.

Run load generators only against approved local targets. Do not point them at
staging or production without explicit owner approval. Never reset retained
rooms or delete evidence to make a run pass.

## Reproduction notes

The repository exposes `npm run test:load`, `scripts/load-worker.mjs`,
`scripts/load-local.mjs`, `scripts/check-load-integrity.mjs` and the strict
runner (`scripts/run-strict-local.mjs`). Load runs use synthetic local identities
and isolated state directories; they do not create Clerk users or touch owner
data. Any run that uses a different host, runtime version or compression setting
must be labelled as a new measurement rather than compared silently with the 19
November table.
