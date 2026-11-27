# Runbook

For a failed bid, check the authoritative room status, player ID, version, leading team, remaining budget and squad reserve. Reconnect to refresh a stale snapshot. When investigating duplicate requests, retain the original action ID.

For local Worker persistence, use a short isolated state directory on Windows. The path-length preflight prevents workerd from opening SQLite at an unsupported path. Preserve the state directory for restart checks. Never reset retained rooms to diagnose a test.

For sign-in failures, verify the environment, allowed origins and presence of the intended publishable key in the built bundle. Keep tokens, invitation URLs and private keys out of logs. For a release incident, pause promotion and verify a compatible prior Worker and frontend before rollback.
