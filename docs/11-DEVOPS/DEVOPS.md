# DevOps
* Monorepo with npm workspaces; the shared package is consumed as TS source in development and compiled to `dist` inside the API Docker image.
* Quality gates: `npm run lint`, `npm run format`, `npm run typecheck`, `npm test`, `npm run build`, `npm run e2e`.
* Background work: `apps/api/src/core/worker.ts` (durable outbox with retry/backoff/dead-letter, due-date reminders); entry points `server.ts` (embedded, `WORKER_ENABLED`) and `worker-main.ts` (dedicated container). Migrations: `core/migrate.ts`, applied before serving.
* Scripts: root `package.json`; API `dev|build|start|test|seed`; web `dev|build|preview|test|e2e`.
* CI: `.github/workflows/ci.yml` (install, lint, format check, typecheck, unit+integration tests, build, Playwright, `npm audit`, and a Docker compose build + smoke job); **never executed on GitHub** - and it intentionally has no deploy/publish step.
* Containers: `infrastructure/docker/*`, `docker-compose.yml` (+ test overlay) - **built, run and verified** with Docker Engine 29.1.3 inside WSL2 (not Docker Desktop). Six services (mongo replica set, redis, mailpit, api, worker, web) with health checks and ordered startup; see `15-OPERATIONS/DOCKER-GUIDE.md` for results and the four problems this run exposed.
* Cloud bootstrap: `scripts/cloud-setup.sh` + `docs/15-OPERATIONS/CLOUD-ENVIRONMENT.md` (network allowlist, no secrets stored). Script reviewed and fixed (see BUG-FIX-LOG #11), syntax-checked, **not run on Linux**.
* Config validation at startup; secrets only via environment; `.gitignore` excludes `.env`, `uploads/`, build output.
* Local verification done: typecheck, tests, production build, compiled-server smoke test, E2E.
