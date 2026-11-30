# Architecture

The Pages entrypoint serves the React client. The Worker checks origin, authenticates Clerk sessions and routes requests by room code. Each Room Durable Object is the single writer for its auction. The shared TypeScript engine applies bids, pause/resume, deadlines, settlement and squad restrictions. A SQLite transaction commits room state and action receipts. An alarm schedules the next authoritative transition.

Clients submit actions over HTTP and consume snapshots over hibernating WebSockets. Expected versions reject stale actions. Action IDs distinguish retries from new bids. A new lot starts with at least 15 seconds. An accepted bid leaves at least 10 seconds on the same server clock. Retried or rejected bids leave that deadline intact. Alarms check the persisted deadline before settling, and browser countdowns display it. On a runtime restart without the host socket, the room holds the remaining time until the host reconnects and resumes.

The Directory Durable Object maintains room membership projections, archives and deletion records. Room authority remains in its owning object. The local Node adapter supports isolated development and browser tests. The local Worker restart test exercises an extended bid through SQLite recovery, host resume and a single settlement.
