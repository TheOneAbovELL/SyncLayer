# Security engineering

Status legend: **Tested** = automated test exercises it; **Implemented** = code present, no dedicated test; **Gap** = not done.

## Authentication
| Control | Status | Evidence |
|---|---|---|
| Argon2id password hashing (`@node-rs/argon2`, m=19 MiB, t=2) | Tested | `unit.test.ts` verifies `$argon2id$` prefix |
| Hashes never returned (`select:false`) | Tested | `api.test.ts` asserts no `passwordHash` in login body |
| Generic login error + dummy hash for unknown users (no user enumeration/timing leak) | Implemented | `modules/auth.ts` |
| Account lockout after 5 failures / 15 min | Tested | `locks out after repeated failures` |
| Per-IP credential rate limit (30 / 15 min) and global API limit (600/min) | Implemented (disabled in tests) | `express-rate-limit`; **memory store: per-instance only** |
| Access JWT 15 min, HS256, held in JS memory only | Implemented | `core/security.ts`, `lib/api.ts` |
| Refresh token: 48-byte random, stored as sha256, HttpOnly + SameSite=Strict + path-scoped cookie, rotated every use | Tested | cookie flags + rotation tests |
| Reuse detection revokes the family (10 s leeway for concurrent refresh) | Tested | `rotates refresh tokens and detects reuse`, `tolerates a concurrent refresh` |
| CSRF: refresh requires custom header `X-Requested-With` (+SameSite=Strict); all other calls use bearer header, not cookies | Tested (403 without header) | |
| Password reset (single use, 1 h, sha256-stored, revokes all sessions) / change password revokes sessions / email verification | Tested (reset), Implemented (others) | |
| Session list + revoke, account deactivation | Implemented | no automated test |
| Email delivery | Tested end to end over SMTP (api → durable outbox → worker → Mailpit) in Docker; a third-party provider is untested. `GET /api/v1/dev/mail` exists only when `NODE_ENV` is not `production` |

## Authorization and tenant isolation
* Roles/actions live in `packages/shared` and are enforced in `requireWorkspace(action)` on the server; the UI uses the same table only to hide buttons.
* **Tested** by `api.test.ts › multi-tenant isolation`: a non-member gets 404 on 12 workspace-scoped GET routes and on write attempts; pairing another workspace's task id with your own workspace id fails; members cannot create projects, escalate roles or invite; guests are read-only; invitation tokens are bound to the invited e-mail and single-use. Admin grants require the owner.
* Documents: visibility `workspace|private` + `sharedWith`; guests need an explicit share; unauthorized document ids return 404. Search applies the same visibility filter; comment search covers **task comments only** (document-comment search was left out because comment visibility depends on document access).
* Audit log: separate collection, mutation hooks throw, no API to modify; **Gap**: not tamper-evident against someone with DB access.

## Input handling
* Every body is parsed by a Zod schema; ObjectIds validated with `asObjectId`; JSON limited to 256 kB; query params that reach Mongo are whitelisted or coerced; NoSQL-operator payloads rejected (**Tested**: `{ $ne: '' }` login → 400).
* User-supplied regex input is escaped (`search.ts`); sort keys are whitelisted.
* XSS: React escapes output; TipTap schema allows only known nodes; links restricted to `http(s)` (toolbar + `protocols` option). Server never renders HTML. **Gap**: no automated XSS payload test through the editor.
* Open redirect via `?next=` fixed (`safeNext`, **Tested**); found by dependency audit of react-router.

## Files
Size limit (multer), allow-list of MIME types **and magic-byte check** (**Tested**: HTML renamed `.png` → 415), server-generated storage keys, sanitized display names, path-traversal guard in the local adapter, quota per workspace, downloads only through the authenticated route with `nosniff`, `Content-Security-Policy: sandbox`, and `attachment` for non-image types. S3 adapter is **untested** (no S3 endpoint available).

## Project-level permissions (new)
Projects can be `private`: invisible (404) to everyone except explicit members and workspace owners/admins. Project roles `manager`/`editor`/`viewer` restrict or elevate access within the workspace role ceiling (a guest cannot become an editor; writing still needs `task.write`). Enforced in tasks, comments, files, documents (a document inherits its project's visibility, including over the WebSocket gateway), search, dashboard, activity, and bulk updates. **Tested** (`features.test.ts`, Playwright "private project").

## Uploads and avatars (hardened in the second iteration)
Magic-byte allow-list (PNG/JPEG/GIF/WebP/PDF/plain text; SVG and HTML are refused), per-file 10 MB cap and 2 MB for avatars with 413 mapping, atomic workspace-quota reservation, target authorization (task: project access; document: document write access; images only), downloads re-check the target, `nosniff` + `Content-Security-Policy: default-src 'none'; sandbox` + `Content-Disposition`, avatars visible only to yourself or people who share a workspace, orphaned blobs removed when the task/document is deleted. Document images store only a file id and are fetched with the viewer's credentials (never a public URL, never base64). **Tested** (spoofed content types, SVG, oversize, cross-tenant ids, guests, quota).

## Email and background jobs
Emails are written to a durable outbox and delivered by the worker; SMTP outages cannot fail API requests. Tokens are in message bodies only (never logged). Poison messages dead-letter instead of crashing the worker. SMTP credentials come from environment variables only.

## Local data on shared computers
Signing out deletes IndexedDB document copies and cached identity/access flags (and warns if unsynced edits exist).

## Transport and headers
API: `helmet` defaults (CSP, HSTS, nosniff, frame-ancestors…), CORS allow-list from `CORS_ORIGIN` with credentials.
SPA (nginx edge, final iteration): a header check against the Docker stack found that **the SPA was served with no security headers at all**. nginx drops server-level `add_header` in any location that sets its own, and no CSP existed. Fixed in `infrastructure/docker/security-headers.conf`, which every location includes: strict CSP (`script-src 'self'`, no inline script, `object-src 'none'`, `frame-ancestors 'none'`; inline styles allowed), `X-Frame-Options DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`. The inline theme script became `/theme-init.js`. **Tested**: `docker-smoke.sh` asserts the headers on `/login` and on a hashed asset; the Playwright sweep fails on any CSP console violation when run against Docker (ADR-0014). HSTS is prepared but commented out until TLS is terminated in front of nginx (not configured here). `/metrics` and `/readyz` are not proxied by nginx (internal only).

## WebSocket
JWT verified at upgrade (401), document access checked (403) - **Tested**; payload cap 2 MiB; 300 messages/s/socket; ping/pong liveness; access re-checked every 30 s; viewers cannot write - **Tested**. Event socket: 1 KB message cap, membership check on `hello`. **Gap**: the access token travels in the WebSocket URL query (needed because browsers cannot set headers on WebSocket); it is short-lived but may appear in proxy logs - configure the proxy to redact it (the app's own logger strips query strings).

## Secrets and logging
No secrets in the repo; `.env` is git-ignored; production refuses to start without `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (**Tested**). `pino` redacts authorization/cookie headers and password/token fields; request logs record method + path without query.

## Dependency audit
* First iteration: react-router open redirect, fixed by upgrading to 7.18.x.
* Second iteration: `zod` < 4.6.6, GHSA-mrhx-c7xc-m3w5 (high). Validating an oversized collection against a constrained schema could exhaust memory. Reachable in principle through every `parse()` of a request body, though bounded by the 256 kB JSON limit. It was accepted at the time.
* **Final iteration: fixed.** `zod` was upgraded to 4.6.7 in `shared`, `api` and `web`, and `@hookform/resolvers` to 5.9.2, which supports Zod 4. No schema needed changes. Typecheck passed and all API, unit and E2E suites were re-run. `npm audit --omit=dev` now reports **0 vulnerabilities**.
* Development-only tooling: see the final report for the vitest/vite/esbuild advisories and their resolution. These packages are not shipped in any image.

## Known security gaps (summary)
Rate-limit state is per-process; auth cache can lag revocation by ≤5 s on other instances; no email verification gate on actions; no malware scan of uploads; audit log not tamper-evident; no security-focused penetration test was performed; cloud S3 untested.

## Added in 1.1
| Control | Status | Evidence |
|---|---|---|
| TOTP two-factor (RFC 6238), asked only after the password; wrong codes count toward lockout | Tested | `v11.test.ts` (RFC vectors, replay rejection), `e2e/v11.spec.ts` |
| Secrets encrypted at rest (AES-256-GCM); a time step is usable once; eight hashed single-use recovery codes | Tested | `v11.test.ts` |
| Email links carry tokens in the URL fragment (never sent to servers or logs) | Tested | `v11.test.ts` |
| Trash visibility: admins see all, others only what they deleted; never items of hidden projects | Tested | `v11.test.ts` |
| Linked documents are filtered by the reader's own document access | Tested | `v11.test.ts` |
| Offline task cache and queue are per user and wiped at sign-out | Tested | `e2e/signout.spec.ts`, `e2e/revocation.spec.ts` |
| Rate limits apply to the real client behind two proxies (`TRUST_PROXY`) | Verified | HTTPS rehearsal |
