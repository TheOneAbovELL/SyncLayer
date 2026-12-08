# SyncLayer 1.1.0: engineering delivery report

2026-12-08 · Windows 11, Ryzen 5 7530U, 16 GB · Docker Engine in WSL2. Raw logs: `pdf-src/evidence-v1.1/`.
**Verdict: complete as an engineering project, with the limits below. Not proven production-ready.**

## Delivered in 1.1
See `CHANGELOG.md`; reasons in `docs/01-PRODUCT/V1.1-PRODUCT-ANALYSIS.md`.

## Passed
| Check | Result |
|---|---|
| Typecheck, lint, format, build, `npm audit` | clean, 0 vulnerabilities |
| API tests on real MongoDB + Redis | 89 passed, 2 skipped (S3 only) |
| Web unit tests | 15 passed |
| Chromium on the Docker stack, final images | 21 passed, 1 skipped (invitation token is not exposed in production mode; covered by an API test) |
| Accessibility and screen-size sweeps on Docker (6 widths, light and dark, public pages), final web build | 13 passed, no CSP violations |
| Firefox (Linux container), final web build, before the server-side search fix | 14 passed, 1 skipped |
| HTTPS production profile, Chromium and WebKit (7 Dec build) | 8 passed |
| Docker smoke, final images | 17 passed |
| Backup and non-destructive restore (7 Dec) | 1014 users, 381 documents, 837 tasks, 12 files matched |

## Performance (local, through nginx, 20 users, 10 s each, 0 errors)
| Request | req/s | p50 ms | p95 ms |
|---|---|---|---|
| auth/me | 172.8 | 115 | 144 |
| task list (200 tasks) | 57.6 | 349 | 429 |
| dashboard | 68.0 | 297 | 372 |
| search | 97.6 | 206 | 239 |

Document sync (7 Dec): p50 51 ms, p95 89 ms, 0 of 500 lost. Email queue: 100 of 100 delivered.

**Comparison with 1.0.** A 7 December run looked slower than 1.0. Running both servers side by side showed that was mostly machine noise (single runs vary up to 2x), except search, which was ~16 % slower. Fixed (defect #57) and re-measured level with 1.0.

## Not verified
Public deployment, real email provider, cloud S3, multiple servers, load or soak testing, the full WebKit suite on 1.1, screen-reader audit, real phones, destructive restore, GitHub Actions. See `KNOWN_LIMITATIONS.md`.

No Git or GitHub operation was performed. No application data or volumes were deleted; only temporary benchmark databases created for the comparison were dropped. Test accounts remain in the database, and the `synclayer-api:v100` image used for the comparison is still present.
