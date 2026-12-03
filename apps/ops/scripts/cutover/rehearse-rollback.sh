#!/usr/bin/env bash
# Rehearse the legacy numbering freeze and its rollback on a LOCAL throwaway database (S21-T02, ADR-26).
#
#   bash apps/ops/scripts/cutover/rehearse-rollback.sh
#   REHEARSAL_URL=postgresql://postgres:postgres@localhost:5433/postgres REHEARSAL_SCHEMA=/private/tmp/indus-public-schema.sql \
#     bash apps/ops/scripts/cutover/rehearse-rollback.sh
#
# Creates the database indus_cutover_rehearsal (dropped and recreated each run), loads the public schema (a schema-only
# dump when REHEARSAL_SCHEMA is given, else minimal stand-ins for quotes, enquiries and counters), applies the freeze
# migration and proves:
#   1. an INSERT into public.quotes and public.enquiries fails with the moved message;
#   2. the legacy allocator's upsert on public.counters fails for scope 'quote' and 'enquiry', both paths;
#   3. the same upsert for scope 'rfq' still works (rollback mode keeps writing legacy RFQs);
#   4. ops.legacy_numbering_frozen()'s query sees all three triggers;
#   5. after the rollback SQL (checklist step 2) the inserts work again and the quote counter sits below <NEXT>.
# Exits non-zero on any mismatch. Refuses any host but localhost: it never touches a hosted database.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
FREEZE="$(ls "$ROOT"/packages/db/migrations/*_freeze_legacy_quote_and_enquiry_numbering.sql | head -1)"
URL="${REHEARSAL_URL:-postgresql://postgres:postgres@localhost:54329/postgres}"
DB=indus_cutover_rehearsal
NEXT=27001

host="$(printf '%s' "$URL" | sed -E 's#^[a-z]+://([^@/]*@)?([^:/?]+).*#\2#')"
case "$host" in
  localhost | 127.0.0.1 | ::1) ;;
  *) echo "refused: $host is not localhost; the rehearsal only runs on a local database" >&2; exit 2 ;;
esac

if command -v psql >/dev/null 2>&1; then
  sql() { psql "${URL%/*}/$1" -v ON_ERROR_STOP=1 -qAt "${@:2}"; }
else
  port="$(printf '%s' "$URL" | sed -E 's#^[a-z]+://([^@/]*@)?[^:/?]+:([0-9]+).*#\2#')"
  ctr="$(docker ps --filter "publish=$port" --format '{{.Names}}' | head -1)"
  [ -n "$ctr" ] || { echo "no psql on PATH and no local container publishing port $port" >&2; exit 2; }
  sql() { docker exec -i "$ctr" psql -U postgres -d "$1" -v ON_ERROR_STOP=1 -qAt "${@:2}"; }
fi

fail=0
expect_error() { # label, database, statement, message regex
  local out
  if out="$(printf '%s\n' "$3" | sql "$2" 2>&1)"; then
    echo "FAIL  $1: succeeded, expected an error"; fail=1
  elif printf '%s' "$out" | grep -qE "$4"; then
    echo "ok    $1"
  else
    echo "FAIL  $1: wrong error: $out"; fail=1
  fi
}
expect_ok() { # label, database, statement
  local out
  if out="$(printf '%s\n' "$3" | sql "$2" 2>&1)"; then echo "ok    $1"; else echo "FAIL  $1: $out"; fail=1; fi
}

echo "DROP DATABASE IF EXISTS $DB; CREATE DATABASE $DB;" | sql postgres
if [ -n "${REHEARSAL_SCHEMA:-}" ]; then
  sql "$DB" < "$REHEARSAL_SCHEMA" >/dev/null
else
  sql "$DB" <<'SQL'
CREATE TABLE public.quotes ("id" text PRIMARY KEY, "code" text NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.enquiries ("id" text PRIMARY KEY, "code" text NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.counters ("scope" text NOT NULL, "year" int NOT NULL, "value" int NOT NULL DEFAULT 0,
  "updatedAt" timestamptz NOT NULL DEFAULT now(), PRIMARY KEY ("scope", "year"));
INSERT INTO public.counters VALUES ('quote', 0, 602, now()), ('enquiry', 2026, 451, now()), ('rfq', 2026, 88, now());
SQL
fi

sql "$DB" < "$FREEZE" >/dev/null
echo "applied $(basename "$FREEZE")"

UPSERT='INSERT INTO public.counters ("scope","year","value","updatedAt") VALUES (%s, %s, 1, now()) ON CONFLICT ("scope","year") DO UPDATE SET "value" = public.counters."value" + 1, "updatedAt" = now();'
expect_error "insert into quotes refused" "$DB" "INSERT INTO public.quotes (\"id\",\"code\") VALUES ('r1','INDUS/Q99999');" 'INDUS/Q numbering has moved to Indus Operations'
expect_error "insert into enquiries refused" "$DB" "INSERT INTO public.enquiries (\"id\",\"code\") VALUES ('r1','ENQ-2026-9999');" 'Enquiry numbering has moved to Indus Operations'
expect_error "quote counter upsert (update path) refused" "$DB" "$(printf "$UPSERT" "'quote'" 0)" 'counters are frozen'
expect_error "quote counter upsert (insert path) refused" "$DB" "$(printf "$UPSERT" "'quote'" 2031)" 'counters are frozen'
expect_error "enquiry counter upsert refused" "$DB" "$(printf "$UPSERT" "'enquiry'" 2026)" 'counters are frozen'
expect_ok "rfq counter upsert still works" "$DB" "$(printf "$UPSERT" "'rfq'" 2026)"
frozen="$(echo "SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND (c.relname, t.tgname) IN (('quotes','quotes_numbering_moved'),('enquiries','enquiries_numbering_moved'),('counters','counters_numbering_moved'));" | sql "$DB")"
[ "$frozen" = 3 ] && echo "ok    three freeze triggers present" || { echo "FAIL  freeze triggers: $frozen of 3"; fail=1; }

# The rollback SQL from the migration header (and cutover checklist step 2), with <NEXT> filled in.
ROLLBACK="$(sed -n '/^-- ROLLBACK/,/^--   COMMIT;/p' "$FREEZE" | sed -n 's/^--   //p' | sed "s/<NEXT>/$NEXT/")"
expect_ok "rollback SQL runs" "$DB" "$ROLLBACK"
expect_ok "insert into quotes works again" "$DB" "INSERT INTO public.quotes (\"id\",\"code\") VALUES ('r2','INDUS/Q$NEXT');"
expect_ok "insert into enquiries works again" "$DB" "INSERT INTO public.enquiries (\"id\",\"code\") VALUES ('r2','ENQ-2026-0452');"
expect_ok "quote counter upsert works again" "$DB" "$(printf "$UPSERT" "'quote'" 0)"
issued="$(echo "SELECT 26386 + value FROM public.counters WHERE scope = 'quote' AND year = 0;" | sql "$DB")"
[ "$issued" = "$NEXT" ] && echo "ok    the legacy allocator's next INDUS/Q is Q$NEXT, not a number Operations used" \
  || { echo "FAIL  legacy allocator issued Q$issued, expected Q$NEXT"; fail=1; }

echo "DROP DATABASE IF EXISTS $DB;" | sql postgres
[ "$fail" = 0 ] && echo "rehearsal passed" || { echo "rehearsal FAILED" >&2; exit 1; }
