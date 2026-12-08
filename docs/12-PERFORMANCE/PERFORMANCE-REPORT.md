# Performance report

> **Read this first.** All numbers come from a single Windows laptop where the load generator (autocannon), the Node API and an *in-memory* single-node MongoDB replica set (`mongodb-memory-server`) compete for the same CPU. They are useful for **relative** comparison before/after a change. They are **not** a statement about production capacity, and nothing here is production-proven.

## Environment
12 logical CPUs, AMD Ryzen 5 7530U with Radeon Graphics, 16 GB RAM, win32 10.0.26300 · Node v22.19 · MongoDB 7.0.24 (memory-server, 1-node replica set) · API run with `tsx` (not the compiled build), `LOG_LEVEL=warn`, rate limits raised.
Reproduce: start the API (`NODE_ENV=development API_PORT=4100 LOG_LEVEL=warn API_RATE_LIMIT=10000000 AUTH_RATE_LIMIT=100000 npm run dev -w @synclayer/api`) then `node scripts/bench/bench-api.mjs http://localhost:4100 10 20` and `node scripts/bench/bench-collab.mjs http://localhost:4100 10 50`.
Dataset: 1 workspace, 1 project, 500 tasks (+ whatever each run adds: the POST scenario creates ~1000 more). 20 concurrent connections, 10 s per scenario. Raw outputs: `docs/12-PERFORMANCE/raw/`.

## API results (requests/s and latency, ms)
| Scenario | Before: rps / p50 / p99 | After: rps / p50 / p99 |
|---|---|---|
| GET /healthz (framework baseline, no DB) | 1945 / 7 / 44 | 1725 / 8 / 62 |
| GET project task list (200 docs) | **31 / 639 / 726** | **78.5 / 247 / 370** |
| GET dashboard (8 parallel queries) | 78.6 / 238 / 724 | 105.8 / 178 / 415 |
| POST task (write + activity record) | 87.9 / 224 / 329 | 118.2 / 163 / 291 |
All runs: 0 non-2xx, 0 errors, 0 timeouts. Baseline variance between runs (healthz 1945 vs 1725 rps) shows the noise floor of this machine is roughly ±10-15 %; gains below that are not meaningful.

## What was changed, and why (optimization log)
1. **`.lean()` on list queries** (tasks, dashboard) - skips Mongoose document hydration for read-only responses.
2. **Compound index `{workspace, project, position, _id}`** - the default board order previously needed an in-memory sort. A regression test asserts the plan is `IXSCAN` with no `SORT` stage (`api.test.ts › query performance guards`).
3. **Project-existence check run in parallel** with the list query.
4. **In-process auth cache (5 s TTL)** for "is the user active" and "workspace role" - every authenticated request previously performed two extra database reads. Measured separately: cumulative effect of 1-4 is the After column. Trade-off: another API instance may honour a revoked membership for up to the TTL; this instance invalidates instantly (test: `auth cache … invalidates immediately`). Set `AUTH_CACHE_TTL_MS=0` to disable.
I did not measure each step in isolation except the first two together (task list 31 → 65.6 rps, p50 639 → 300 ms), so per-step attribution beyond that is not claimed.

## Bisection of the remaining gap (honest bottleneck analysis)
After optimization, a route with **no DB and no auth** behind the `/api` rate limiter ran at ~1040 rps, versus ~175 rps for `/auth/me` (JWT + 2 reads, measured before the cache). The raw driver on this machine does ~0.9 ms per sequential `findOne` but only ~1500 simple parallel ops/s from the in-memory `mongod`. So on this rig throughput is bounded by (a) the co-located in-memory MongoDB, (b) per-request database round-trips, and (c) the rate-limiter (≈-35 % vs healthz). **The gap between healthz (~1.7k rps) and the task list (~79 rps) is not fully explained or removed.** Next steps (not done): CPU profile with `node --cpu-prof`, run MongoDB on separate hardware, measure with the compiled build, and re-test with Redis-backed rate limiting.

## Real-time synchronization latency
Two WebSocket clients per document, 10 documents in parallel, 50 sequential edits each; latency = time from one client's local Yjs insert until the other client's `Y.Doc` contains it (includes: network loopback, server apply, MongoDB append is *not* on this path because fan-out happens before persistence completes).
| Run | samples | lost | p50 | p95 | p99 | max |
|---|---|---|---|---|---|---|
| Run 1 (taken before the HTTP optimizations) | 500 | 0 | 29.5 ms | 48.1 ms | 56.7 ms | 61.2 ms |
| Run 2 (taken after them) | 500 | 0 | 7.2 ms | 88.4 ms | 108.1 ms | 129.3 ms |
The collab path was not touched by the HTTP optimizations (WebSocket auth only verifies the JWT), so the two runs exercise the same code; the spread (p50 29.5 vs 7.2 ms, p95 48 vs 88 ms) is run-to-run noise on this machine, not an optimization. Zero updates lost in 1000 samples.

## Not measured (and therefore not claimed)
Concurrent users beyond 20 HTTP connections / 20 sockets; WebSocket connection stability over hours; memory and CPU profiles; MongoDB `explain`/profiler on a realistic dataset (only the index-usage guard exists); background-job load (there is no separate worker); reconnection storms; frontend rendering performance (only bundle size: 917 kB single JS file before code-splitting; now main 410 kB + editor chunk 527 kB raw). Capacity planning in SYSTEM_DESIGN is *assumption-based*, not measured.

## Version 1.1: side-by-side comparison with 1.0 (2026-12-08)
Single runs on this laptop vary by up to a factor of two, so absolute numbers from different days must not be compared. The 1.0 server (rebuilt from the source snapshot) and the 1.1 server ran at the same time against separate fresh databases, alternating rounds.
```
1.0 server vs 1.1 server, same machine and day, separate fresh databases, 7 alternating rounds of 5 s, 10 users, 200 tasks.
Before the search fix:
list 1.0: median 63.8 req/s, p50 157 ms, 84416 bytes, rounds 58,60,64,68,72,62,68
list 1.1: median 66.4 req/s, p50 149 ms, 86416 bytes, rounds 55,66,61,69,70,71,64
list: 1.1 was at least as fast in 3 of 7 paired rounds
search 1.0: median 109.2 req/s, p50 88 ms, 1019 bytes, rounds 109,109,112,115,105,112,84
search 1.1: median 91.4 req/s, p50 106 ms, 1019 bytes, rounds 91,94,93,91,88,94,82
search: 1.1 was at least as fast in 0 of 7 paired rounds
After the search fix:
list 1.0: median 47.0 req/s, p50 212 ms, 84416 bytes, rounds 35,36,42,47,47,61,64
list 1.1: median 49.8 req/s, p50 200 ms, 86416 bytes, rounds 32,48,43,50,61,59,62
list: 1.1 was at least as fast in 4 of 7 paired rounds
search 1.0: median 86.0 req/s, p50 112 ms, 1019 bytes, rounds 82,87,86,83,79,101,89
search 1.1: median 89.0 req/s, p50 106 ms, 1019 bytes, rounds 76,82,89,96,84,92,104
search: 1.1 was at least as fast in 4 of 7 paired rounds
```
Result: task list level; search was ~16 % slower and was fixed (BUG-FIX-LOG #57).
