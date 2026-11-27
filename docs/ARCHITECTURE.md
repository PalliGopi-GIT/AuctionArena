# Architecture

The Pages entrypoint serves the React client. The Worker checks origin, authenticates Clerk sessions and routes requests by room code. Each Room Durable Object is the single writer for its auction. The shared TypeScript engine applies bids, pause/resume, deadlines, settlement and squad restrictions. A SQLite transaction commits room state and action receipts. An alarm schedules the next authoritative transition.

Clients submit actions over HTTP and consume snapshots over hibernating WebSockets. Expected versions reject stale actions. Action IDs distinguish retries from new bids. Browser countdowns display the server deadline and have no authority to settle a lot.

The Directory Durable Object maintains room membership projections, archives and deletion records. Room authority remains in its owning object. The local Node adapter supports isolated development and browser tests. Worker integration tests are needed to verify SQLite, alarm and restart behavior in workerd.
