#!/usr/bin/env bash
# S37-T02 · every 10 s, fetch 20 storefront URLs and append status and time_total (CSV). Public pages only.
# Usage: storefront-probe.sh <seconds> [base] > store.csv   (URL list: STOREFRONT_PROBE_PATHS, one path per line, or
# the default set below; product paths come from the sitemap at start so no product is named here).
set -euo pipefail
SECONDS_TOTAL="${1:?seconds}"
BASE="${2:-https://indushydraulics.com}"
mapfile_compat() { local i=0; while IFS= read -r l; do PATHS[i++]="$l"; done; }
PATHS=()
if [ -n "${STOREFRONT_PROBE_PATHS:-}" ]; then mapfile_compat < "$STOREFRONT_PROBE_PATHS"
else
  PATHS=(/ /search?q=valve /blog /contact)
  while IFS= read -r p; do PATHS+=("$p"); done < <(curl -s "$BASE/sitemap.xml" | grep -oE '<loc>[^<]+</loc>' | sed -E 's#</?loc>##g; s#^https?://[^/]+##' | grep -E '^/(c|p)/' | head -16)
fi
echo "at,path,status,time_total"
end=$(( $(date +%s) + SECONDS_TOTAL ))
while [ "$(date +%s)" -lt "$end" ]; do
  for p in "${PATHS[@]}"; do
    r=$(curl -s -o /dev/null -w "%{http_code},%{time_total}" --max-time 20 "$BASE$p" || echo "000,20")
    echo "$(date -u +%FT%TZ),$p,$r"
  done
  sleep 10
done
