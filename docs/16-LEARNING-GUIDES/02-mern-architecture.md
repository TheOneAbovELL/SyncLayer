# 02. Understanding the MERN architecture

## The concept
MongoDB (data), Express (HTTP), React (UI), Node (runtime). Here all TypeScript.

## Why SyncLayer needs it
Brief requirement, and one language end-to-end lets validation (Zod) be shared.

## How it works / how SyncLayer implements it
React SPA talks JSON to Express; Express uses Mongoose to MongoDB; extra: WebSockets for collaboration, Yjs for documents.

## Source files
`apps/api/package.json`, `apps/web/package.json`, ADR-0001

## How to run it
Run both dev servers; open the Network tab.

## How to test it
`npm run build` compiles both; `npm run e2e -w @synclayer/web` drives the whole stack.

## Common mistakes
Treating MongoDB as schemaless (we use schemas + indexes); putting business rules only in React.

## Interview questions
- Why Express over NestJS here? Why is the API a modular monolith?

## Possible improvements
Introduce a service layer where logic is reused across modules.
