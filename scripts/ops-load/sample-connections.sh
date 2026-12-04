#!/usr/bin/env bash
# S37-T02 · every 5 s, one CSV row of connection counts (SELECT only):
#   timestamp, ops_app total, ops_app active, ops_app idle in transaction, all clients, max_connections
# Usage: sample-connections.sh <postgres URL> <seconds> > conn.csv
# The URL is read from the argument only and never printed. psql runs in the local ops-pg container when no psql
# is installed (the URL must then be reachable from Docker).
set -euo pipefail
URL="${1:?postgres URL}"
SECONDS_TOTAL="${2:?seconds}"
SQL="set default_transaction_read_only = on; select to_char(now() at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), count(*) filter (where usename = 'ops_app'), count(*) filter (where usename = 'ops_app' and state = 'active'), count(*) filter (where usename = 'ops_app' and state = 'idle in transaction'), count(*), current_setting('max_connections') from pg_stat_activity where backend_type = 'client backend';"
run() {
  if command -v psql >/dev/null; then psql "$URL" -At -F, -c "$SQL" | tail -1
  else docker exec -i -e PGURL="$URL" ops-pg sh -c 'psql "$PGURL" -At -F, -f -' <<<"$SQL" | tail -1; fi
}
echo "at,ops_app,ops_app_active,ops_app_idle_tx,all_clients,max_connections"
end=$(( $(date +%s) + SECONDS_TOTAL ))
while [ "$(date +%s)" -lt "$end" ]; do run || echo "$(date -u +%FT%TZ),,,,,"; sleep 5; done
