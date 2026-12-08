# ADR-0009: Storage abstraction with local and S3-compatible adapters; authorized downloads only
**Status:** Accepted (2026-12-07) · **Decision ID:** ADR-0009

## Context
Files must be private to workspaces.

## Problem
Where to store and how to serve.

## Alternatives considered
Public bucket + signed URLs; static folder; database blobs.

## Decision
`Storage` interface (`put/get/del`) with local filesystem and S3 adapters; files streamed through an authenticated route; server-generated keys; magic-byte validation; quota counter on the workspace.

## Rationale
No guessable public URLs; policy enforced in one place.

## Advantages
Simple, auditable access control.

## Disadvantages
All bytes flow through the API (no CDN offload); no AV scanning.
*Update (final iteration):*
* The S3 adapter is verified against a local S3-compatible server (RustFS, through `docker-compose.s3.yml`) by `test/storage.test.ts`.
* An upload UI exists.
* Quota is reserved atomically.
* A missing blob returns 404 (`BlobMissingError`).
* Deleting a workspace removes its blobs.

## Trade-offs
Security and simplicity first, throughput later (pre-signed URLs *proposed*).

## Consequences
Large-file performance work needed before production.

## Implementation references
`modules/storage.ts`, `modules/files.ts`
