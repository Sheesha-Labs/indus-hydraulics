#!/usr/bin/env bash
# S37-T04 · quarterly restore drill (apps/ops/docs/backup-and-restore.md). Run by Ayush on his Mac:
#   OPS_MIGRATION_URL=<postgres role> scripts/ops-backup/restore-drill.sh "<off-project folder>/ops-YYYYMMDD.dump.age"
#
# Decrypts the dump with `age -d` (the private key is typed or read from the person's own key file, never stored
# here), restores the `ops` schema into a fresh local Docker Postgres of the server's major version with stub roles,
# then runs verify-restore.ts (row counts against the dump's backup_run row, one read per key table, three storage
# objects against stored_file.sha256) and records the result. The decrypted stream goes straight into pg_restore.
set -euo pipefail

DUMP="${1:?path to ops-YYYYMMDD.dump.age}"
: "${OPS_MIGRATION_URL:?set OPS_MIGRATION_URL (postgres role, to read the dump record and record the drill)}"
: "${OPS_BACKUP_AGE_IDENTITY:?set OPS_BACKUP_AGE_IDENTITY (path to your age key file)}"
command -v age >/dev/null || { echo "age is not installed (brew install age)" >&2; exit 2; }
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
NAME="ops-restore-drill"
PORT="${OPS_RESTORE_PORT:-54399}"

MAJOR="$(docker run --rm -e PGURL="$OPS_MIGRATION_URL" postgres:17 sh -c 'psql "$PGURL" -At -c "select current_setting('"'"'server_version_num'"'"')::int / 10000"')"
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=drill -p "127.0.0.1:$PORT:5432" "postgres:$MAJOR" >/dev/null
until docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done
docker exec "$NAME" psql -U postgres -q -c "CREATE ROLE ops_app NOLOGIN" -c "CREATE ROLE ops_maint NOLOGIN" \
  -c "CREATE ROLE anon NOLOGIN" -c "CREATE ROLE authenticated NOLOGIN" -c "CREATE DATABASE restored"
# The ops schema uses pg_trgm (Supabase keeps it in `extensions`); a few views read website tables in `public`,
# which this dump does not hold: those views fail to restore and are listed, the tables and data do not.
docker exec "$NAME" psql -U postgres -d restored -q -c "CREATE SCHEMA extensions" \
  -c "CREATE EXTENSION pg_trgm WITH SCHEMA extensions"

started="$(date -u +%FT%TZ)"
LOG="$(mktemp)"
age -d -i "$OPS_BACKUP_AGE_IDENTITY" "$DUMP" \
  | docker exec -i "$NAME" pg_restore -U postgres -d restored --no-owner 2>"$LOG" || true
echo "Restored $(basename "$DUMP") into the local drill database; $(grep -c 'ERROR' "$LOG" || true) restore errors (views over website tables expected):"
grep 'ERROR' "$LOG" | cut -c1-160 | head -20 || true
rm -f "$LOG"

(cd "$ROOT/apps/ops" && \
  OPS_RESTORED_URL="postgresql://postgres:drill@127.0.0.1:$PORT/restored" \
  bun --conditions=react-server scripts/verify-restore.ts --dump "$(basename "$DUMP")" --started "$started")
echo "Done. Remove the drill database with: docker rm -f $NAME"
