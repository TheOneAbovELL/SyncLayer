# Backup and restore

## What to back up
| Data | Where | Backed up by |
|---|---|---|
| Everything durable: users, sessions, workspaces, projects, tasks, documents (`docupdates` = Yjs log, `docsnapshots` = history), comments, notifications, files metadata, outbox, migrations | MongoDB database `synclayer` (volume `synclayer_mongo-data`) | `mongodump --archive --gzip --oplog` |
| Uploaded file bytes (attachments, document images, avatars) | volume `synclayer_uploads` (local driver) or the S3 bucket | tarball of the volume; for S3 use bucket versioning / replication |
| Redis | presence only, ephemeral | not backed up (by design) |

Files metadata (MongoDB) and file bytes (volume/bucket) are separate stores: back them up together. The script does both in one run. Because uploads are write-once, with random keys that are never overwritten, a tarball taken right after the dump is consistent for every record in that dump.

## Commands (run inside WSL/Linux from the repository root, stack running)
```bash
bash scripts/backup.sh                              # -> backups/<UTC stamp>/{mongo.archive.gz, uploads.tar.gz, MANIFEST, SHA256SUMS}
bash scripts/restore.sh backups/<stamp> --verify    # SAFE: restores into scratch DB synclayer_restorecheck, compares counts, drops it
bash scripts/restore.sh backups/<stamp> --yes       # DESTRUCTIVE: takes a pre-restore backup, stops api+worker, replaces DB + uploads, restarts
```
From Windows PowerShell:
```powershell
wsl -d Ubuntu -u root -- bash -lc "cd /mnt/c/Users/omjee/OneDrive/Desktop/SyncLayer && bash scripts/backup.sh"
```
* The backup is **online**: `--oplog` gives a point-in-time-consistent dump of the replica set while the app keeps running.
* `restore.sh` refuses to run if `SHA256SUMS` does not match.
* `backups/` is git- and docker-ignored. Copy backup folders off the machine (another disk or cloud storage). A backup on the same disk is not a backup.

## Verified (2026-12-07, this machine)
See `docs/17-FINAL-REPORTS/FINAL-ENGINEERING-DELIVERY-REPORT.md` §Backup for the exact run: `backup.sh` on the live stack, then `restore.sh --verify`, which matched users, documents, tasks and files counts against the manifest in a scratch database. The live data was untouched. **The destructive `--yes` path was not executed** on this machine, to avoid replacing your existing data. It uses the same `mongorestore` invocation as the verified path, plus `--drop`.

## Client-side note
IndexedDB copies on users' devices can bring back edits made after the backup point. They merge back in on reconnect (CRDT), which is usually what you want, but you should know about it when restoring to an older point.

## Production
Prefer the platform's continuous backup (for example Atlas PITR) for MongoDB and bucket versioning for files. Keep `scripts/backup.sh` as a portable, provider-independent export. Run `restore.sh --verify` against a recent backup on a schedule: a backup that was never restored is untested.
