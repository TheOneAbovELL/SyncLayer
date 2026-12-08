#!/usr/bin/env bash
# Online backup of the compose stack's data (run from the repo root, inside Linux/WSL, with the stack up):
#   bash scripts/backup.sh                  -> backups/<UTC timestamp>/{mongo.archive.gz,uploads.tar.gz,MANIFEST}
# MongoDB: mongodump --archive --gzip --oplog (consistent point-in-time snapshot of the replica set; the app keeps running).
# Uploads: tar of the uploads volume (read-only mount). Redis is not backed up: it only holds ephemeral presence data.
# Read-only for the running stack: nothing is stopped, deleted or pruned.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-backups/$(date -u +%Y%m%dT%H%M%SZ)}"
mkdir -p "$OUT"
PROJECT=$(docker compose config --format json 2>/dev/null | python3 -c 'import sys,json; print(json.load(sys.stdin)["name"])' 2>/dev/null || echo synclayer)

echo "-> mongodump (oplog-consistent) to $OUT/mongo.archive.gz"
docker compose exec -T mongo mongodump --quiet --archive --gzip --oplog > "$OUT/mongo.archive.gz"

echo "-> uploads volume to $OUT/uploads.tar.gz"
docker run --rm -v "${PROJECT}_uploads:/src:ro" -v "$(pwd)/$OUT:/dst" alpine:3 tar -C /src -czf /dst/uploads.tar.gz .

{
  echo "created_utc=$(date -u +%FT%TZ)"
  echo "mongo_bytes=$(stat -c %s "$OUT/mongo.archive.gz")"
  echo "uploads_bytes=$(stat -c %s "$OUT/uploads.tar.gz")"
  echo "users=$(docker compose exec -T mongo mongosh synclayer --quiet --eval 'db.users.countDocuments()')"
  echo "documents=$(docker compose exec -T mongo mongosh synclayer --quiet --eval 'db.docs.countDocuments()')"
  echo "tasks=$(docker compose exec -T mongo mongosh synclayer --quiet --eval 'db.tasks.countDocuments()')"
  echo "files=$(docker compose exec -T mongo mongosh synclayer --quiet --eval 'db.files.countDocuments()')"
} > "$OUT/MANIFEST"
(cd "$OUT" && sha256sum mongo.archive.gz uploads.tar.gz > SHA256SUMS)
cat "$OUT/MANIFEST"
echo "Backup complete: $OUT"
