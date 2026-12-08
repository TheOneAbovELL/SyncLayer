# Production checklist

`[x]` = done and verified in this repository (locally). `[ ]` = must be done by the operator at deployment time (needs credentials, a domain, or infrastructure that does not exist here).

## Done in the codebase
- [x] Secrets only from environment / untracked `.env`; production refuses to start without `MONGODB_URI` and both `JWT_*` secrets (tested)
- [x] Versioned migrations run before serving (tested)
- [x] Durable outbox for email with retry, backoff and dead-letter (tested); real SMTP via `nodemailer` (verified against Mailpit)
- [x] Retention: TTL on notifications (90 d), activity (365 d), finished outbox jobs (7 d)
- [x] S3-compatible storage driver (verified against RustFS, a local S3-compatible server)
- [x] Edge security headers + strict CSP (verified by smoke test and Playwright)
- [x] Non-root containers, health checks for every service including the worker, graceful SIGTERM shutdown (verified)
- [x] Backup and non-destructive restore verification scripts (verified on the local stack)
- [x] `npm audit`: 0 vulnerabilities, production and development dependencies (2026-12-07)

## Operator tasks (cannot be done without your infrastructure)
- [ ] MongoDB replica set with ≥3 nodes (or managed) and scheduled `scripts/backup.sh` (or provider PITR); run `restore.sh --verify` monthly
- [ ] Generate production secrets in a secret manager; rotation plan (rotating `JWT_*` signs everyone out)
- [ ] Domain, TLS at the proxy, then enable HSTS (`security-headers.conf`)
- [ ] `CORS_ORIGIN` and `APP_URL` set to the exact public origin
- [ ] Proxy access logs redact `?token=` for `/collab` and `/events`
- [ ] Real SMTP provider credentials; SPF/DKIM/DMARC for the sending domain; test password-reset email end to end
- [ ] Private S3 bucket + least-privilege access key (Put/Get/Delete on that bucket only); bucket versioning for backups
- [ ] Restrict `/metrics` (it is not proxied by nginx; keep it internal) and wire alerts (`MONITORING-AND-ALERTING.md`)
- [ ] If more than one API instance: shared rate-limit store and document-affine routing (`DEPLOYMENT-GUIDE.md` §9)
- [ ] Load test on production-like hardware with `scripts/bench/*`
- [ ] Independent security review / penetration test (none performed)
- [ ] Run the GitHub Actions workflow once on a real runner (never executed)
