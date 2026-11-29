-- Indus Operations · S12-T00 · the identifier-check log (ADR-13)
--
-- One row per check of one exact outgoing content (subject, bodies, recipients, attachment names and hashes):
--
--   inputSha256         outboundContentHash() of that content; with checkVersion and direction it is the cache key
--                       (the same bytes are never checked twice) and the key the send gate looks for (S12-T01b).
--   deterministicFindings   the ops-core scan's hits; any hit means passed = false and can never be overridden.
--   modelVerdict        clear · finding · skipped · error. An error never passes.
--   override*           the Owner's logged reason for a model-only finding; all three set together or none.
--
-- Append-only for ops_app except the three override columns (column-level UPDATE grant).

BEGIN;

CREATE TABLE IF NOT EXISTS ops.identifier_check_run (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  direction               text NOT NULL CHECK (direction IN ('to_supplier', 'to_client', 'query')),
  "subjectType"           ops."RecordType",
  "subjectId"             uuid,
  "enquiryId"             uuid REFERENCES ops.enquiry(id) ON DELETE SET NULL,
  "inputSha256"           char(64) NOT NULL CHECK ("inputSha256" ~ '^[0-9a-f]{64}$'),
  "checkVersion"          text NOT NULL,
  "deterministicFindings" jsonb NOT NULL DEFAULT '[]',
  "modelVerdict"          text NOT NULL CHECK ("modelVerdict" IN ('clear', 'finding', 'skipped', 'error')),
  "modelFindings"         jsonb NOT NULL DEFAULT '[]',
  "aiCallId"              uuid,
  passed                  boolean NOT NULL,
  "overrideReason"        text,
  "overriddenById"        uuid REFERENCES ops."user"(id) ON DELETE RESTRICT,
  "overriddenAt"          timestamptz(3),
  "createdAt"             timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT identifier_check_run_input_key UNIQUE ("inputSha256", "checkVersion", direction),
  CONSTRAINT identifier_check_run_override_all_or_none CHECK (
    ("overrideReason" IS NULL AND "overriddenById" IS NULL AND "overriddenAt" IS NULL)
    OR ("overrideReason" IS NOT NULL AND "overriddenById" IS NOT NULL AND "overriddenAt" IS NOT NULL
        AND length(btrim("overrideReason")) >= 10)
  )
);

CREATE INDEX IF NOT EXISTS identifier_check_run_subject_idx
  ON ops.identifier_check_run ("subjectType", "subjectId", "createdAt");
CREATE INDEX IF NOT EXISTS identifier_check_run_enquiry_idx
  ON ops.identifier_check_run ("enquiryId", "createdAt");

ALTER TABLE ops.identifier_check_run ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'identifier_check_run'
                 AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.identifier_check_run AS PERMISSIVE FOR ALL TO ops_app
      USING (true) WITH CHECK (true);
  END IF;
END $$;

-- Default privileges may have granted more: take everything back, then grant exactly what the app needs.
REVOKE ALL ON ops.identifier_check_run FROM ops_app;
GRANT SELECT, INSERT ON ops.identifier_check_run TO ops_app;
GRANT UPDATE ("overrideReason", "overriddenById", "overriddenAt") ON ops.identifier_check_run TO ops_app;

COMMIT;
