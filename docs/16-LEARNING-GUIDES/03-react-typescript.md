# 03. React and TypeScript application structure

## The concept
Components are functions of state; TypeScript checks shapes at compile time.

## Why SyncLayer needs it
A collaborative UI has lots of async state; types prevent mismatches with the API.

## How it works / how SyncLayer implements it
Server state in TanStack Query (cache, invalidation); local UI state in `useState`; global state only for auth/toasts (Zustand). Pages in `pages/`, primitives in `components/ui.tsx`.

## Source files
`web/src/pages/work.tsx`, `lib/api.ts`, `lib/store.ts`, `components/ui.tsx`

## How to run it
`npm run dev:web`; open a project board.

## How to test it
`npm run typecheck -w @synclayer/web`; `npm test -w @synclayer/web` (RTL).

## Common mistakes
Copying server data into `useState` (stale); forgetting query invalidation after a mutation; `any` creeping in (there are some).

## Interview questions
- How does optimistic board movement roll back?

## Possible improvements
Replace `any` with generated API types from the OpenAPI file.
