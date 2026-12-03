-- S29 (boards 59 and 166): catalogue matching and the hand-off of suggestions to the website team.
--   ops.catalogue_match          one decision per enquiry line (matched, to check, no match, rejected) with its
--                                confidence, method and who decided
--   ops.catalogue_suggestion     the supplier-free payload sent, when the website confirmed the hidden draft, the
--                                last error and the attempts (5xx and network errors are retried, at most 3)

BEGIN;

ALTER TABLE ops.catalogue_suggestion
  ADD COLUMN IF NOT EXISTS "payload" JSONB,
  ADD COLUMN IF NOT EXISTS "draftedAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "lastError" TEXT,
  ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS ops.catalogue_match (
  "id"                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "enquiryLineId"          UUID NOT NULL REFERENCES ops.enquiry_line(id) ON DELETE CASCADE,
  "partId"                 UUID REFERENCES ops.part(id),
  "catalogueProductId"     TEXT,
  "catalogueVariantPartNo" TEXT,
  "confidencePct"          NUMERIC(5, 2),
  "method"                 TEXT NOT NULL CHECK ("method" IN ('mpn_exact', 'variant_exact', 'cross_ref', 'trigram', 'manual', 'none')),
  "status"                 TEXT NOT NULL CHECK ("status" IN ('matched', 'to_check', 'no_match', 'rejected')),
  "decidedById"            UUID,
  "decidedAt"              TIMESTAMPTZ(3),
  "createdAt"              TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT catalogue_match_line_key UNIQUE ("enquiryLineId")
);
CREATE INDEX IF NOT EXISTS catalogue_match_part_idx ON ops.catalogue_match ("partId");

ALTER TABLE ops.catalogue_match ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'catalogue_match' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.catalogue_match TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.catalogue_match TO ops_app;

COMMIT;
