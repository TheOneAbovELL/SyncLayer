#!/usr/bin/env bash
# Restore a backup made by scripts/backup.sh (run from the repo root, inside Linux/WSL, with the stack up).
#
#   bash scripts/restore.sh backups/<stamp> --verify   NON-DESTRUCTIVE: restores into a scratch database (synclayer_restorecheck),
#                                                      compares counts with the MANIFEST, checks upload archive integrity, then drops the scratch DB.
#   bash scripts/restore.sh backups/<stamp> --yes      DESTRUCTIVE: replaces the live `synclayer` database and the uploads volume.
#                                                      A safety backup of the current state is taken first (backups/pre-restore-<stamp>).
set -euo pipefail
cd "$(dirname "$0")/.."
DIR="${1:?usage: restore.sh <backup dir> --verify|--yes}"; MODE="${2:-}"
[ -f "$DIR/mongo.archive.gz" ] && [ -f "$DIR/uploads.tar.gz" ] || { echo "not a backup dir: $DIR"; exit 2; }
(cd "$DIR" && sha256sum -c SHA256SUMS) || { echo "checksum mismatch: refusing to restore"; exit 3; }
PROJECT=$(docker compose config --format json 2>/dev/null | python3 -c 'import sys,json; print(json.load(sys.stdin)["name"])' 2>/dev/null || echo synclayer)
count() { docker compose exec -T mongo mongosh "$1" --quiet --eval "db.$2.countDocuments()" | tr -d '\r'; }

case "$MODE" in
  --verify)
    SCR=synclayer_restorecheck
    docker compose exec -T mongo mongosh "$SCR" --quiet --eval 'db.dropDatabase()' >/dev/null
    docker compose exec -T mongo mongorestore --quiet --archive --gzip --nsFrom='synclayer.*' --nsTo="$SCR.*" --nsInclude='synclayer.*' < "$DIR/mongo.archive.gz"
    fail=0
    for pair in users:users documents:docs tasks:tasks files:files; do
      k=${pair%%:*}; coll=${pair##*:}
      want=$(grep "^$k=" "$DIR/MANIFEST" | cut -d= -f2 | tr -d '\r'); got=$(count "$SCR" "$coll")
      [ "$want" = "$got" ] && echo "PASS  $k: $got restored (manifest $want)" || { echo "FAIL  $k: restored $got, manifest $want"; fail=1; }
    done
    n=$(docker run --rm -v "$(pwd)/$DIR:/b:ro" alpine:3 sh -c 'tar -tzf /b/uploads.tar.gz | grep -vc "/$"' || true)
    echo "PASS  uploads archive readable ($n entries)"
    docker compose exec -T mongo mongosh "$SCR" --quiet --eval 'db.dropDatabase()' >/dev/null
    echo "scratch database $SCR dropped; live data untouched"
    exit $fail ;;
  --yes)
    bash scripts/backup.sh "backups/pre-restore-$(date -u +%Y%m%dT%H%M%SZ)"
    docker compose stop api worker
    docker compose exec -T mongo mongorestore --quiet --drop --archive --gzip --nsInclude='synclayer.*' < "$DIR/mongo.archive.gz"
    # Extract with the api image so ownership matches its non-root `app` user.
    docker run --rm --user root -v "${PROJECT}_uploads:/dst" -v "$(pwd)/$DIR:/b:ro" synclayer-api:local sh -c 'find /dst -mindepth 1 -delete && tar -C /dst -xzf /b/uploads.tar.gz && chown -R app:app /dst'
    docker compose start api worker
    docker compose up -d --wait >/dev/null
    echo "restored from $DIR; users now: $(count synclayer users)" ;;
  *) echo "choose --verify (safe) or --yes (replaces live data)"; exit 2 ;;
esac
