# 01. Understanding the SyncLayer codebase

## The concept
A monorepo is several packages in one repository sharing tooling: here `apps/api`, `apps/web`, `packages/shared`.

## Why SyncLayer needs it
You will revisit this code months from now; a map of "where does X happen" saves hours.

## How it works / how SyncLayer implements it
Browser → `web/src/main.tsx` routes → pages call `lib/api.ts` → `/api/v1/*` handled in `api/src/app.ts` → `modules/*` → Mongoose `models/index.ts`. Documents additionally use `lib/collab.ts` ↔ `collab/server.ts`. Roles/permissions/Zod schemas are shared from `packages/shared/src/index.ts`.

## Source files
`apps/api/src/server.ts`, `app.ts`, `apps/web/src/main.tsx`, `packages/shared/src/index.ts`

## How to run it
`npm install`, `npm run dev:api`, `npm run dev:web`; follow one request in the browser network tab, e.g. moving a card (`POST …/tasks/:id/move`).

## How to test it
`npm test` then read `api.test.ts` top to bottom - it is an executable tour of the rules.

## Common mistakes
Editing a TS file in `packages/shared` and forgetting both apps consume it; assuming a UI check is security (it is not).

## Interview questions
- Where is authorization enforced for a workspace route? What does the shared package buy you?

## Possible improvements
Split modules into smaller files; add ESLint boundaries to forbid cross-module imports.
