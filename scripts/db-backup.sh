#!/usr/bin/env bash
# Stone AIO DB backup: pg_dump (custom format) of $DATABASE_URL.
# Usage: DATABASE_URL=postgresql://... scripts/db-backup.sh [output-dir]
# Never prints the connection string. Output: stoneaio-YYYYMMDD-HHMMSS.dump
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
OUT_DIR="${1:-./backups}"
mkdir -p "$OUT_DIR"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
OUT="$OUT_DIR/stoneaio-$STAMP.dump"
pg_dump --format=custom --no-owner --no-privileges --file="$OUT" "$DATABASE_URL"
echo "Backup written: $OUT ($(du -h "$OUT" | cut -f1))"
# Retention hint only — provider PITR + off-site copy are the real policy
# (docs/runbooks/backup-restore.md). Keep the newest 14 local dumps.
ls -t "$OUT_DIR"/stoneaio-*.dump 2>/dev/null | tail -n +15 | xargs -r rm --
