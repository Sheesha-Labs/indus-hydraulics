-- Indus Operations · S13-T00 · research sweeps, the item-signature cache, equivalence decisions and provenance
--
--   research_sweep      one row per (run, trade group, region): the unit the run function works through, its sub-cap,
--                       cost, turns, the queries that actually ran, and whether it finished, stopped or hit the cap.
--   research_cache      candidates found for an item signature in a region, reused until expiresAt (research.limits
--                       cacheDays) so the same spec is never searched twice in a season.
--   research_run        the Owner's extra allowance, the stop flag, the groups covered and where a resume starts.
--   research_candidate  evidence ({ url, quote, verified }[]), its sweep, the directory company it duplicates, why it
--                       was judged not suitable, and what the extraction found for the verify step (facts).
--   enquiry_line        the "do not offer" part numbers and who decided the equivalents policy, when (board 125).
--   supplier_profile    which run found the supplier, its priority then, and who confirmed the guessed type (126).
--
-- Idempotent throughout; no rows written.

BEGIN;

CREATE TABLE IF NOT EXISTS ops.research_sweep (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "runId"             uuid NOT NULL REFERENCES ops.research_run(id) ON DELETE CASCADE,
  "enquiryId"         uuid NOT NULL REFERENCES ops.enquiry(id),
  "tradeGroupId"      uuid NOT NULL REFERENCES ops.trade_group(id),
  region              text NOT NULL CHECK (region IN ('uae', 'gcc', 'india', 'oem_authorised', 'china')),
  status              text NOT NULL DEFAULT 'queued'
                      CHECK (status IN ('queued', 'running', 'done', 'stopped', 'budget_reached', 'failed', 'skipped_cached')),
  "subCapUsd"         numeric(12,6) NOT NULL CHECK ("subCapUsd" >= 0),
  "costUsd"           numeric(12,6) NOT NULL DEFAULT 0 CHECK ("costUsd" >= 0),
  turns               int NOT NULL DEFAULT 0 CHECK (turns >= 0),
  "currentSearchText" text,
  queries             jsonb NOT NULL DEFAULT '[]',
  "candidatesFound"   int NOT NULL DEFAULT 0 CHECK ("candidatesFound" >= 0),
  signature           text,
  error               text,
  "startedAt"         timestamptz(3),
  "endedAt"           timestamptz(3),
  CONSTRAINT research_sweep_run_group_region_key UNIQUE ("runId", "tradeGroupId", region)
);
CREATE INDEX IF NOT EXISTS research_sweep_enquiry_status_idx ON ops.research_sweep ("enquiryId", status);

CREATE TABLE IF NOT EXISTS ops.research_cache (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  signature     text NOT NULL,
  region        text NOT NULL CHECK (region IN ('uae', 'gcc', 'india', 'oem_authorised', 'china')),
  candidates    jsonb NOT NULL,
  "sourceRunId" uuid REFERENCES ops.research_run(id) ON DELETE SET NULL,
  "createdAt"   timestamptz(3) NOT NULL DEFAULT now(),
  "expiresAt"   timestamptz(3) NOT NULL,
  CONSTRAINT research_cache_signature_region_key UNIQUE (signature, region)
);
CREATE INDEX IF NOT EXISTS research_cache_expires_idx ON ops.research_cache ("expiresAt");

ALTER TABLE ops.research_run
  ADD COLUMN IF NOT EXISTS "extraAllowanceUsd" numeric(12,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "stopRequestedAt"   timestamptz(3),
  ADD COLUMN IF NOT EXISTS "stopRequestedById" uuid REFERENCES ops."user"(id),
  ADD COLUMN IF NOT EXISTS "groupIds"          uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "resumeFromRegion"  text;

ALTER TABLE ops.research_candidate
  ADD COLUMN IF NOT EXISTS evidence            jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS "sweepId"           uuid REFERENCES ops.research_sweep(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "dedupeCompanyId"   uuid REFERENCES ops.company(id),
  ADD COLUMN IF NOT EXISTS "notSuitableReason" text,
  ADD COLUMN IF NOT EXISTS facts               jsonb NOT NULL DEFAULT '{}';

ALTER TABLE ops.enquiry_line
  ADD COLUMN IF NOT EXISTS "doNotOfferPartNos"      text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "equivalentsDecidedById" uuid REFERENCES ops."user"(id),
  ADD COLUMN IF NOT EXISTS "equivalentsDecidedAt"   timestamptz(3);

ALTER TABLE ops.supplier_profile
  ADD COLUMN IF NOT EXISTS "foundByRunId"      uuid REFERENCES ops.research_run(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "foundPriority"     text,
  ADD COLUMN IF NOT EXISTS "typeConfirmedById" uuid REFERENCES ops."user"(id);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'research_run_resume_region_check') THEN
    ALTER TABLE ops.research_run ADD CONSTRAINT research_run_resume_region_check
      CHECK ("resumeFromRegion" IS NULL OR "resumeFromRegion" IN ('uae', 'gcc', 'india', 'oem_authorised', 'china'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'research_run_extra_allowance_check') THEN
    ALTER TABLE ops.research_run ADD CONSTRAINT research_run_extra_allowance_check CHECK ("extraAllowanceUsd" >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_profile_found_priority_check') THEN
    ALTER TABLE ops.supplier_profile ADD CONSTRAINT supplier_profile_found_priority_check
      CHECK ("foundPriority" IS NULL OR "foundPriority" IN ('a', 'b', 'c'));
  END IF;
  -- A not-suitable judgement always says why.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'research_candidate_not_suitable_reason_check') THEN
    ALTER TABLE ops.research_candidate ADD CONSTRAINT research_candidate_not_suitable_reason_check
      CHECK (status <> 'not_suitable' OR "notSuitableReason" IS NOT NULL);
  END IF;
END $$;

-- One candidate per name within a sweep: recording the same supplier twice is an upsert, not a duplicate.
CREATE UNIQUE INDEX IF NOT EXISTS research_candidate_sweep_name_key
  ON ops.research_candidate ("sweepId", lower(name)) WHERE "sweepId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS research_candidate_group_idx ON ops.research_candidate ("runId", "tradeGroupId");

ALTER TABLE ops.research_sweep ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.research_cache ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'research_sweep'
                 AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.research_sweep AS PERMISSIVE FOR ALL TO ops_app USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'research_cache'
                 AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.research_cache AS PERMISSIVE FOR ALL TO ops_app USING (true) WITH CHECK (true);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ops_maint') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'research_cache'
                   AND policyname = 'ops_maint_purge') THEN
      CREATE POLICY ops_maint_purge ON ops.research_cache AS PERMISSIVE FOR ALL TO ops_maint USING (true) WITH CHECK (true);
    END IF;
    GRANT SELECT, DELETE ON ops.research_cache TO ops_maint;
  END IF;
END $$;

-- Default privileges may have granted more: take everything back, then grant exactly what the app needs.
REVOKE ALL ON ops.research_sweep FROM ops_app;
GRANT SELECT, INSERT, UPDATE ON ops.research_sweep TO ops_app;
REVOKE ALL ON ops.research_cache FROM ops_app;
GRANT SELECT, INSERT, UPDATE ON ops.research_cache TO ops_app;

COMMIT;
