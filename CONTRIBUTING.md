# Contributing
1. `npm install`; run `npm run typecheck && npm test && npm run build` before any change is considered done; run `npm run e2e -w @synclayer/web` for UI/collab changes.
2. Every workspace-scoped query must filter by `workspace`; add an isolation assertion to `apps/api/test/api.test.ts` for new endpoints; regenerate the API reference with `node scripts/gen-api-docs.mjs`.
3. Keep sync-state wording honest (`docs/08-…`): never show "Synced" for data the server has not acknowledged.
4. Record architectural decisions as ADRs in `docs/13-ENGINEERING-DECISIONS/`, bugs in `docs/14-IMPLEMENTATION-LOG/BUG-FIX-LOG.md`, and update the traceability matrix. Do not mark a feature Verified without a functional test.
5. Never commit `.env`, secrets or `uploads/`. Do not add real credentials to tests or docs.
6. Publishing is the owner's decision: the intended future repository is https://github.com/TheOneAbovELL/SyncLayer.git (reference only; nothing has been pushed from this project).
