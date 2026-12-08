# Local setup (verified on Windows 11, Node 22, no Docker, no local MongoDB/Redis)

```powershell
git clone <your-fork-url> synclayer   # or copy the folder; no remote operations are required
cd synclayer
npm install
npm run dev:api        # terminal 1: http://localhost:4000 (uses an in-memory MongoDB replica set if MONGODB_URI is empty)
npm run dev:web        # terminal 2: http://localhost:5173
```
The first API start downloads a MongoDB binary (~600 MB, needs `fastdl.mongodb.org`). **Data is ephemeral** in this mode.
Demo data: stop nothing, run `npm run seed` while `MONGODB_URI` points at your database (the seed refuses production). With the in-memory DB the seed would populate a *different* throwaway instance, so for a persistent demo run MongoDB yourself (below) and set `MONGODB_URI`. Seeded users: `ada@demo.test`, `grace@demo.test`, password `demo-password-123` (demo only).
Mail: no real email; read tokens at `GET http://localhost:4000/api/v1/dev/mail` (non-production only).

## With a real MongoDB / Redis (Linux/macOS or WSL)
`bash scripts/cloud-setup.sh` installs and starts Redis and MongoDB (replica set `rs0`), installs dependencies and creates `.env` with generated secrets. **That script has been syntax-checked but not executed on Linux yet.** Then `npm run dev:api` / `npm run dev:web`.

## Tests and build
`npm run typecheck` · `npm test` · `npm run build` · `npm run e2e -w @synclayer/web` (see TESTING-STRATEGY).
Production-like local run: `npm run build`, then `NODE_ENV=production MONGODB_URI=... JWT_ACCESS_SECRET=... JWT_REFRESH_SECRET=... node apps/api/dist/server.js` and serve `apps/web/dist` with any static server that proxies `/api`, `/collab`, `/events` to the API (`infrastructure/docker/nginx.conf` shows the rules).


## Quality gates and the Docker stack (added 2026-12-07)
```powershell
npm run lint ; npm run format ; npm run typecheck ; npm test ; npm run build ; npm run e2e
node scripts/make-env.mjs        # untracked .env with generated secrets
docker compose up -d --build --wait   # http://localhost:18080 (see DOCKER-GUIDE.md)
```
