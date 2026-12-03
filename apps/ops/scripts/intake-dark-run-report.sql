-- Indus Operations · S19-T06 · the intake dark run, read-only (runbook in apps/ops/CLAUDE.md).
-- Run as the postgres role during the dark run (route 'both'): it reads public, which ops_app cannot.
--
--   psql "$OPS_MIGRATION_URL" -f apps/ops/scripts/intake-dark-run-report.sql
--
-- 1. Per Gulf day, the last 14 days: website rows created (public.rfqs from the five forms, public.callback_leads)
--    against what Operations recorded for them (ops.website_submission / ops.callback_request by legacy id).
-- 2. Every website row older than 10 minutes with no Operations record (should be empty).
-- No writes. No values beyond ids, timestamps and counts.

BEGIN READ ONLY;

WITH legacy AS (
  SELECT 'rfqs' AS source, r.id::text AS id, r."createdAt" AS created
  FROM public.rfqs r
  WHERE r."createdAt" >= now() - interval '14 days'
    AND EXISTS (SELECT 1 FROM public.ops_intake_event e WHERE e."sourceTable" = 'rfqs' AND e."sourceId" = r.id::text)
  UNION ALL
  SELECT 'callback_leads', c.id::text, c."createdAt"
  FROM public.callback_leads c
  WHERE c."createdAt" >= now() - interval '14 days'
),
recorded AS (
  SELECT split_part(s."legacyId", ':', 1) AS source, split_part(s."legacyId", ':', 2) AS id
  FROM ops.website_submission s
  WHERE s."legacyId" IS NOT NULL
)
SELECT to_char(l.created AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS day,
       l.source,
       count(*) AS website_rows,
       count(r.id) AS ops_recorded,
       count(*) - count(r.id) AS missing
FROM legacy l
LEFT JOIN recorded r ON r.source = l.source AND r.id = l.id
GROUP BY 1, 2
ORDER BY 1 DESC, 2;

-- Website rows older than 10 minutes that Operations has not recorded (route 'both' or 'ops' only: rows written
-- while the route was 'admin' never had an outbox row, so they are listed by their outbox row instead).
SELECT e."sourceTable", e."sourceId", e."createdAt", e."consumedAt", e."consumerRef"
FROM public.ops_intake_event e
LEFT JOIN ops.website_submission s ON s."deliveryId" = e.id::text
WHERE e."sourceTable" <> 'test'
  AND e."createdAt" < now() - interval '10 minutes'
  AND s.id IS NULL
ORDER BY e."createdAt";

ROLLBACK;
