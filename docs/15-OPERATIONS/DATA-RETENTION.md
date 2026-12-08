# Data retention (as implemented)
| Data | Retention | Mechanism |
|---|---|---|
| Sessions | 30 days | TTL index on `expiresAt` |
| Yjs update log | compacted to 1 row / 200 updates | `compact()` |
| Auto snapshots | newest 30 per document | `snapshot()` |
| Manual & pre-restore snapshots | indefinite | - |
| Comments | soft delete (body blanked) | - |
| Audit events | indefinite, immutable via API | schema hooks |
| Activity, notifications, expired invitations | **indefinite - no purge job** (gap) | - |
| Deleted document / workspace | hard delete, no trash | `DELETE` routes |
| Client IndexedDB | until the user clears site data; not removed at logout (**privacy gap**: shared computers) |
