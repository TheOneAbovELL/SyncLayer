# Known limitations (honest register)

Version 1.1.0, 2026-12-07. "Not implemented" means exactly that; "not verified" means it was never executed.

## 1. Not verified
* No public deployment. HTTPS was rehearsed locally with a locally-issued certificate, not a public one.
* Real SMTP provider and cloud S3 (verified against Mailpit and RustFS only).
* Multiple API instances; production load or soak testing.
* The GitHub Actions workflow and `scripts/cloud-setup.sh` have never run.
* Manual screen-reader audit; real phones; Safari on Apple hardware.
* The destructive restore path (`restore.sh --yes`).

## 2. Environment notes
* Docker Desktop is not installed; Docker Engine inside WSL2 is used. WSL stops when idle unless something holds it open (the start script does).
* Playwright's Firefox does not start natively on this Windows build; it runs in a Linux container.
* WebKit does not send `Secure` cookies over plain `http://localhost`.

## 3. Functional limits
* Offline: documents and tasks already opened on the device. Comments, files, dependencies, links, bulk edits and settings need a connection.
* Live updates cover documents, presence and notifications only. Task boards, lists and member lists show other people's changes after the window is refocused (once the cached data is 15 seconds old), on navigation or on refresh; the events socket does not announce task or member changes.
* Subtasks are one level deep. The timeline is read-only. No touch drag-and-drop on the board.
* Comments attach to a whole document, not to selected text. No visual version diff.
* Markdown export keeps text structure; images are referenced, not embedded.
* Projects are archived, not trashed. Deleting a workspace is permanent. Trashed files count against the quota until purged.
* Email is delivered at least once. No mobile or web push.
* No billing, single sign-on, chat or third-party integrations (deliberate, see `docs/01-PRODUCT/V1.1-PRODUCT-ANALYSIS.md`).

## 4. Design limits
* Collaboration rooms, rate limits and the auth cache are per process (events cross processes through Redis).
* The access token travels in the WebSocket query string; redact it in proxy logs (the production profile does).
* Rotating `JWT_REFRESH_SECRET` makes stored two-factor secrets unreadable; users then need a recovery code.
* After an offline sign-out the server session is revoked only once the server is reachable.

## 5. Vercel
* Prepared and tested locally, **never deployed**: see `docs/15-OPERATIONS/VERCEL-DEPLOYMENT.md`.
* WebSockets are ended by the platform (after 5 minutes on the free plan) and reconnect. Files are limited to 4 MB.
* No worker: retries and reminders need site traffic or the daily scheduled request.

## 6. Security gaps
No antivirus scanning of uploads, no tamper-evident audit log, no independent penetration test.
