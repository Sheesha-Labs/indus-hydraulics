-- Drop the SEO health score cache (2026-12-05).
--
-- The admin SEO Health tab, the `scoreEntity` scorer and the nightly Inngest job that filled this table
-- (`seo.health.recompute_all`) were removed together. Nothing reads or writes `seo_health_scores` any more:
-- no view, foreign key or function depends on it (checked on production on 2026-12-05). It held a recomputable
-- cache (8,816 rows, last written 2026-12-02), so dropping it loses nothing that cannot be rebuilt.
--
-- The `SeoEntityType` enum stays: other tables use it.
--
-- Safe to apply before or after the deploy that removes the Prisma model: the deployed code never queries it.
-- Idempotent.

DROP TABLE IF EXISTS public.seo_health_scores;
