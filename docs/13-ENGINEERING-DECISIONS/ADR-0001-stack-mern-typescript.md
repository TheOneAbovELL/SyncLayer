# ADR-0001: MERN stack with TypeScript
**Status:** Accepted (2026-12-07) · **Decision ID:** ADR-0001

## Context
The brief mandates MongoDB/Express/React/Node and asks for strict typing.

## Problem
Choose a language/tooling baseline that keeps client, server and validation consistent.

## Alternatives considered
Plain JavaScript; separate client/server types; NestJS; Next.js full-stack.

## Decision
Node + Express + Mongoose on the server, React + Vite on the client, TypeScript strict everywhere, npm workspaces monorepo with a shared package (`packages/shared`) for roles, permissions and Zod schemas.

## Rationale
One language; the permission table and request schemas are written once and used by API (enforcement) and UI (form validation, hiding buttons). Express is small and transparent; Vite gives fast builds.

## Advantages
Shared validation prevents drift; type errors caught in CI; fast dev loop.

## Disadvantages
Express has no built-in DI/structure (we impose modules by convention); Mongoose typings are loose in places (some `any` in UI/API glue); no ESLint configured yet.

## Trade-offs
Chose minimal frameworks over NestJS to avoid decorator/DI overhead for a project of this size.

## Consequences
Shared package is consumed from source (no build step), so apps must transpile TS (tsx/vite do).

## Implementation references
`package.json`, `tsconfig.base.json`, `packages/shared/src/index.ts`
