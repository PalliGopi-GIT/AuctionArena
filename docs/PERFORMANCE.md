# Performance evidence

Local Worker checks exercised room creation, persistence across restarts, WebSocket delivery, room isolation and budget consistency. The current engineering handoff records local runs at 10, 50 and 100 connected users. These figures do not establish staging or production capacity.

For comparisons, preserve room size, action rate, room count and transport settings. Record latency percentiles, disconnects, action errors, expected versus observed deliveries and SQLite integrity. Keep single-runtime and multi-runtime results separate. Run load generators only on approved local targets.
