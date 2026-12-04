#!/usr/bin/env bash
# S37-T04 · monthly encrypted dump of the `ops` schema, kept off the Supabase project (apps/ops/docs/backup-and-restore.md).
#
# Run by Ayush on his Mac, first working day of the month (a Today task reminds him):
#   OPS_MIGRATION_URL=<postgres role, session pooler :5432> \
#   OPS_BACKUP_AGE_RECIPIENT=<age public recipient> \
#   OPS_BACKUP_DIR=<off-project folder> \
#   scripts/ops-backup/monthly-dump.sh
#
# pg_dump runs in a Docker image of the server's major version and is piped straight into `age`: the dump never
# exists unencrypted on disk. Then sha256, size and key-table row counts are recorded as a backup_run row.
set -euo pipefail

: "${OPS_MIGRATION_URL:?set OPS_MIGRATION_URL (postgres role)}"
: "${OPS_BACKUP_AGE_RECIPIENT:?set OPS_BACKUP_AGE_RECIPIENT (age public recipient)}"
: "${OPS_BACKUP_DIR:?set OPS_BACKUP_DIR (off-project folder)}"
command -v age >/dev/null || { echo "age is not installed (brew install age)" >&2; exit 2; }
command -v docker >/dev/null || { echo "docker is required for pg_dump" >&2; exit 2; }
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

# No dump while a hosted build runs or within an hour of a storefront production deploy (pooler budget).
if command -v npx >/dev/null; then
  building="$(npx --yes vercel api "/v6/deployments?state=BUILDING,QUEUED,INITIALIZING&limit=5" 2>/dev/null | grep -c '"uid"' || true)"
  if [ "${building:-0}" -gt 0 ]; then echo "A hosted build is in flight; try later." >&2; exit 3; fi
  recent="$(npx --yes vercel api "/v6/deployments?target=production&state=READY&limit=1&since=$(( ($(date +%s) - 3600) * 1000 ))" 2>/dev/null | grep -c '"uid"' || true)"
  if [ "${recent:-0}" -gt 0 ]; then echo "A production deploy finished in the last hour; try later." >&2; exit 3; fi
fi

psql_q() { docker run --rm -i -e PGURL="$OPS_MIGRATION_URL" "postgres:${MAJOR:-17}" sh -c 'psql "$PGURL" -At -v ON_ERROR_STOP=1 -c "$1"' -- "$1"; }
MAJOR="$(psql_q "select current_setting('server_version_num')::int / 10000")"
STAMP="$(date +%Y%m%d)"
mkdir -p "$OPS_BACKUP_DIR"
OUT="$OPS_BACKUP_DIR/ops-$STAMP.dump.age"
if [ -e "$OUT" ]; then echo "$OUT exists; one dump a day." >&2; exit 4; fi

COUNTS="$(psql_q "select json_object_agg(t, n) from (
  select 'enquiry' t, count(*) n from ops.enquiry union all
  select 'enquiry_line', count(*) from ops.enquiry_line union all
  select 'supplier_quote', count(*) from ops.supplier_quote union all
  select 'quotation', count(*) from ops.quotation union all
  select 'order', count(*) from ops.\"order\" union all
  select 'client_invoice', count(*) from ops.client_invoice union all
  select 'mail_message', count(*) from ops.mail_message union all
  select 'assistant_action', count(*) from ops.assistant_action union all
  select 'issued_number', count(*) from ops.issued_number union all
  select 'stored_file', count(*) from ops.stored_file) c")"

started="$(date -u +%FT%TZ)"
docker run --rm -i -e PGURL="$OPS_MIGRATION_URL" "postgres:$MAJOR" \
  sh -c 'pg_dump "$PGURL" --schema=ops --format=custom --no-owner --no-privileges' \
  | age -r "$OPS_BACKUP_AGE_RECIPIENT" -o "$OUT"
SHA="$(shasum -a 256 "$OUT" | cut -d' ' -f1)"
BYTES="$(wc -c < "$OUT" | tr -d ' ')"
echo "Dump written: $(basename "$OUT") · $BYTES bytes · sha256 $SHA"

(cd "$ROOT/apps/ops" && bun scripts/ops-backup-record-run.ts db_monthly succeeded \
  --started "$started" --bytes "$BYTES" --sha256 "$SHA" \
  --location "Off-project folder · $(basename "$OUT")" --detail "{\"counts\":$COUNTS}")
