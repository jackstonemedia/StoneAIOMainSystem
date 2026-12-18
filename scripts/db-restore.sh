#!/usr/bin/env bash
# Stone AIO DB restore: pg_restore a custom-format dump into $DATABASE_URL.
# Usage: DATABASE_URL=postgresql://... scripts/db-restore.sh <dump-file>
# DESTRUCTIVE: drops and recreates objects in the target database.
# Requires CONFIRM_RESTORE=yes so it can never run by accident.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
DUMP="${1:?dump file path is required}"
[ -f "$DUMP" ] || { echo "Dump not found: $DUMP" >&2; exit 1; }
if [ "${CONFIRM_RESTORE:-}" != "yes" ]; then
  echo "Refusing: set CONFIRM_RESTORE=yes to restore into the target DB." >&2
  echo "Target host/db (password hidden): $(echo "$DATABASE_URL" | sed -E 's#(://[^:/@]+):[^@]*@#\1:***@#')" >&2
  exit 1
fi
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$DATABASE_URL" "$DUMP"
echo "Restore complete from $DUMP"
