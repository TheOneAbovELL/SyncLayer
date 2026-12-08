# Performance optimization log
Environment and caveats: PERFORMANCE-REPORT.md (single laptop, in-memory MongoDB, noise ±10-15 %).
| Step | Change | Measured effect (rps / p50 ms) |
|---|---|---|
| 0 | baseline (after fixing the benchmark script, BUG #7) | task list 31 / 639; dashboard 78.6 / 238; POST task 87.9 / 224 |
| 1 | `.lean()` on list/dashboard queries + compound index `{workspace,project,position,_id}` | task list 65.6 / 300; dashboard 83 / 231; POST 86.3 / 226 |
| 2 | lean auth/tenant lookups + parallel project check | task list 66.7 / 295; dashboard 86.1 / 224; POST 79.2 / 239 (within noise of step 1) |
| 3 | 5 s auth/membership cache | task list 78.5 / 247; dashboard 105.8 / 178; POST 118.2 / 163 |
Bisection (before step 3): healthz 1618 rps; `/api` route without DB 1043 rps; `/auth/me` 174 rps; `/notifications` 189 rps. Not resolved: the gap between ~1.7k rps (no DB) and ~80-120 rps (DB-backed) on this rig. Next steps are listed in the report.
