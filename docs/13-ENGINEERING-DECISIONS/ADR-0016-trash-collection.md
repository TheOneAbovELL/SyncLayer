# ADR-0016: deletion moves records to a trash collection
**Status:** accepted (2026-12-07, v1.1)

## Context
Deleting a task or document was permanent.

## Decision
Move the raw record into `trashes` in a transaction. Related data stays keyed by the same id. Restore re-inserts it; the worker purges after 30 days.

## Alternatives
A `deletedAt` flag would require every current and future query to filter it; one omission leaks deleted data.

## Consequences
No existing query changed. Comment search must exclude trashed tasks. Quota is released only at purge. Projects are archived rather than trashed.
