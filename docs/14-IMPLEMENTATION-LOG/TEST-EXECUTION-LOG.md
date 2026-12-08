# Test execution log (only runs that actually happened)
| Run | Command | Result |
|---|---|---|
| API integration/collab (first, 2 files) | `vitest run` | api 17/17 passed; collab suite failed to load (OverwriteModelError) |
| API collab (after fork isolation) | `vitest run test/collab.test.ts` | 6/9 passed, 3 failed (awareness test client bug; cold-room hang; eviction) |
| API full | `vitest run` | 34/34 passed after fixes #1, #2 |
| API full (+leeway test, cache test, index guard) | `npm test` | 37/37 passed (unit 8, integration 20, collab 9) |
| Web unit | `vitest run` | 7/7 passed |
| Typecheck | `npm run typecheck` | pass |
| Build | `npm run build` | pass (web JS was one 917 kB file; after lazy-loading document pages: main 410 kB + editor chunk 527 kB, raw uncompressed) |
| Compiled API smoke | `node dist/server.js` (development) | `/readyz` ready, `/metrics` served; production without config fails with clear message |
| E2E first runs | `playwright test` | multiple failures → fixed bugs #3-#5, #9, #10, #14 |
| E2E final | `playwright test` ×5 consecutive | 7/7 passed each time (~52 s) |
| Benchmarks | `scripts/bench/*` | see PERFORMANCE-REPORT (first API run invalid: bug #7) |
| Audit | `npm audit --omit=dev` | initial 3 (1 moderate, 2 high) → after react-router upgrade 1 high (zod, accepted) |
Not run: Docker build, GitHub Actions, Linux `cloud-setup.sh`, Redis integration, any production deployment, accessibility tooling, cross-browser.

## 2026-12-07 second iteration: executed results
All numbers below were produced by actually running the command on this machine (Windows 11, AMD Ryzen 5 7530U, 16 GB; Docker Engine 29.1.3 in WSL2).

| Gate | Command | Result |
|---|---|---|
| Types | `npm run typecheck` | 0 errors (shared, api, web) |
| Lint | `npx eslint .` | 0 errors, 0 warnings |
| Format | `npm run format` | all files conform |
| API tests, in-memory Mongo | `npm test -w @synclayer/api` | 61 passed, 1 skipped (the Redis-only presence test) |
| API tests, **real Mongo replica set + Redis containers** | `MONGODB_URI=mongodb://127.0.0.1:27018/synclayer_it?directConnection=true REDIS_URL=redis://127.0.0.1:6380 npm test -w @synclayer/api` (overlay compose file) | **62 passed**, run twice back-to-back on the same database |
| Web unit | `npm test -w @synclayer/web` | 7 passed |
| Production build | `npm run build` | success |
| E2E, dev servers | `npx playwright test` | 14 passed (7 pre-existing + 7 new feature tests) |
| E2E, **Docker stack** (`E2E_EXTERNAL=1`, port 18080, Mailpit) | same | **14 passed** |
| Accessibility + responsive + dark sweep (dev) | `e2e/visual.spec.ts` | 4 passed (15 pages x light/dark x 1280 px/390 px; axe WCAG2 A/AA serious+critical = 0; no horizontal overflow). Screenshots in `docs/17-FINAL-REPORTS/screenshots/v2` |
| Accessibility sweep against Docker stack | same, `SHOT_DIR` elsewhere | 4 passed |
| Docker smoke | `bash scripts/docker-smoke.sh` | see TESTING-STRATEGY (run twice; first 15/15) |
| Audit | `npm audit --omit=dev` | 1 high (zod, accepted, see SECURITY.md) |

Earlier in the iteration the same suites failed several times; the defects are listed in `BUG-FIX-LOG.md` #16-#32. Failed runs are not hidden: e.g. the first accessibility sweep reported 12+ violations per page set and the first Docker E2E attempts failed with `ECONNREFUSED`/wrong-port responses before #18/#19 were understood.
