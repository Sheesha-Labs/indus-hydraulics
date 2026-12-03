-- Indus Operations · S20-T01 + S20-T02a · the Zoho Books connection and the history import engine.
--
-- Zoho (08-map-integrations §4, ADR-17):
--   integration_connection  apiDomain, accountsServer, dataCentre (from the multi-DC callback and the token response;
--                           never hard-coded), orgName (the pinned organisation; its id is externalOrg), scopes,
--                           readOnly (true until S21 asks for write scopes).
--   oauth_state             provider ('google' | 'zoho') and mode ('read_only' | 'write'): the Zoho consent reuses the
--                           single-use, hashed, 10-minute state rows. Role and address carry a fixed marker for Zoho.
--   zoho_sync_cursor        one row per pulled module: last_modified_time reached, last run, page, overlap minutes.
--   zoho_object_map         Ops record ↔ Zoho object, with Zoho's number and last-modified time, the Ops version
--                           pushed and the payload hash (a push that changes nothing sends nothing).
--   zoho_sync_log           payload, payloadHash: what a push built (a dry_run row shows the payload).
-- Import engine (ADR-08, ADR-09, ADR-10):
--   imported_record         touchedAt, touchedReason: set when a person or a non-import action changes a record the
--                           import created, or another record starts to use it. Undo keeps touched records.
--   ai_call                 importJobId: a Batches call made for an import (its cost is the job's, never the month's).
--   ops.import_undo_quotation(id)  SECURITY DEFINER: undo deletes an imported, untouched quotation, its lines and
--                           its issued number (ops_app has no DELETE on either table).
--   import_job              kind (full | incremental | legacy_delta), parentJobId (a re-run), pausedReason,
--                           reservedUsd (the one-time budget: reserved before each Batches submit, settled from
--                           results; decision: kept on the job, not in ai_budget whose month key the monthly
--                           reserve function owns), createdById, startConfirmedAt (the "no storefront deploy or
--                           IndexNow submission in the last hour" tick), draftKey (idempotent start).
--
-- RLS and grants follow the S00 pattern. Idempotent. Apply after 202612031643_ops_s20_enum_values.sql.

BEGIN;

ALTER TABLE ops.integration_connection
  ADD COLUMN IF NOT EXISTS "apiDomain"      text,
  ADD COLUMN IF NOT EXISTS "accountsServer" text,
  ADD COLUMN IF NOT EXISTS "dataCentre"     text,
  ADD COLUMN IF NOT EXISTS "orgName"        text,
  ADD COLUMN IF NOT EXISTS "scopes"         text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "readOnly"       boolean NOT NULL DEFAULT true;

ALTER TABLE ops.oauth_state
  ADD COLUMN IF NOT EXISTS "provider" text NOT NULL DEFAULT 'google',
  ADD COLUMN IF NOT EXISTS "mode"     text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'oauth_state_provider_check') THEN
    ALTER TABLE ops.oauth_state ADD CONSTRAINT oauth_state_provider_check CHECK ("provider" IN ('google', 'zoho'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'oauth_state_mode_check') THEN
    ALTER TABLE ops.oauth_state ADD CONSTRAINT oauth_state_mode_check
      CHECK ("mode" IS NULL OR "mode" IN ('read_only', 'write'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS ops.zoho_sync_cursor (
  "module"           text PRIMARY KEY CHECK ("module" IN ('contacts', 'estimates', 'invoices', 'customerpayments')),
  "lastModifiedTime" timestamptz(3),
  "lastRunAt"        timestamptz(3),
  "lastPage"         integer NOT NULL DEFAULT 0,
  "overlapMinutes"   integer NOT NULL DEFAULT 10 CHECK ("overlapMinutes" BETWEEN 0 AND 120),
  "updatedAt"        timestamptz(3) NOT NULL DEFAULT now()
);
ALTER TABLE ops.zoho_sync_cursor ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS ops.zoho_object_map (
  "id"                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "opsType"           ops."RecordType",
  "opsId"             uuid,
  "zohoModule"        text NOT NULL CHECK ("zohoModule" IN ('contacts', 'estimates', 'invoices', 'customerpayments')),
  "zohoId"            text NOT NULL,
  "zohoNumber"        text,
  "zohoLastModified"  timestamptz(3),
  "opsVersionPushed"  integer,
  "payloadHash"       text,
  "createdAt"         timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt"         timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT zoho_object_map_ops_pair CHECK (("opsType" IS NULL) = ("opsId" IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS zoho_object_map_zoho_key ON ops.zoho_object_map ("zohoModule", "zohoId");
CREATE UNIQUE INDEX IF NOT EXISTS zoho_object_map_ops_key ON ops.zoho_object_map ("opsType", "opsId", "zohoModule");
CREATE INDEX IF NOT EXISTS zoho_object_map_number ON ops.zoho_object_map ("zohoModule", "zohoNumber");
ALTER TABLE ops.zoho_object_map ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['zoho_sync_cursor', 'zoho_object_map'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = t AND policyname = 'ops_app_all') THEN
      EXECUTE format('CREATE POLICY ops_app_all ON ops.%I AS PERMISSIVE FOR ALL TO ops_app USING (true) WITH CHECK (true)', t);
    END IF;
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.zoho_sync_cursor TO ops_app;
GRANT SELECT, INSERT, UPDATE ON ops.zoho_object_map TO ops_app;

-- The payload a push built (dry_run rows show it on Settings › Integrations) and its hash.
ALTER TABLE ops.zoho_sync_log
  ADD COLUMN IF NOT EXISTS "payload"     jsonb,
  ADD COLUMN IF NOT EXISTS "payloadHash" text;

ALTER TABLE ops.imported_record
  ADD COLUMN IF NOT EXISTS "touchedAt"     timestamptz(3),
  ADD COLUMN IF NOT EXISTS "touchedReason" text;
CREATE INDEX IF NOT EXISTS imported_record_job_untouched ON ops.imported_record ("jobId") WHERE "touchedAt" IS NULL AND "undoneAt" IS NULL;

ALTER TABLE ops.import_job
  ADD COLUMN IF NOT EXISTS "kind"             text NOT NULL DEFAULT 'full',
  ADD COLUMN IF NOT EXISTS "parentJobId"      uuid REFERENCES ops.import_job ("id"),
  ADD COLUMN IF NOT EXISTS "pausedReason"     text,
  ADD COLUMN IF NOT EXISTS "reservedUsd"      numeric(12,6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "createdById"      uuid REFERENCES ops."user" ("id"),
  ADD COLUMN IF NOT EXISTS "startConfirmedAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS "draftKey"         text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'import_job_kind_check') THEN
    ALTER TABLE ops.import_job ADD CONSTRAINT import_job_kind_check CHECK ("kind" IN ('full', 'incremental', 'legacy_delta'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'import_job_paused_reason_check') THEN
    ALTER TABLE ops.import_job ADD CONSTRAINT import_job_paused_reason_check
      CHECK ("pausedReason" IS NULL OR "pausedReason" IN ('person', 'budget', 'mailbox', 'zoho', 'pooler'));
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS import_job_draft_key ON ops.import_job ("draftKey") WHERE "draftKey" IS NOT NULL;
CREATE INDEX IF NOT EXISTS import_job_status_created ON ops.import_job ("status", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS import_candidate_job_entity_status ON ops.import_candidate ("jobId", "entity", "status");

-- Model calls made for an import job (Batches results), so the summary's cost matches ai_call for the job. The
-- one-time budget is the job's own; these calls never touch the monthly ai_budget.
ALTER TABLE ops.ai_call ADD COLUMN IF NOT EXISTS "importJobId" uuid REFERENCES ops.import_job ("id");
CREATE INDEX IF NOT EXISTS ai_call_import_job ON ops.ai_call ("importJobId") WHERE "importJobId" IS NOT NULL;

-- Undo of an imported quotation (ADR-11). ops_app has no DELETE on quotation or issued_number; this function deletes
-- one quotation, its lines and its issued number only when the quotation came from an import (origin <> 'ops') and
-- an imported_record row for it is untouched and not yet undone. Anything else is refused (returns false).
CREATE OR REPLACE FUNCTION ops.import_undo_quotation(p_id uuid) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ops, pg_temp AS $fn$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM ops.quotation q
    WHERE q."id" = p_id AND q."origin" <> 'ops'
      AND EXISTS (SELECT 1 FROM ops.imported_record r
                  WHERE r."recordType" = 'quotation' AND r."recordId" = p_id
                    AND r."touchedAt" IS NULL AND r."undoneAt" IS NULL)
  ) THEN
    RETURN false;
  END IF;
  DELETE FROM ops.quotation_line WHERE "quotationId" = p_id;
  DELETE FROM ops.issued_number WHERE "recordType" = 'quotation' AND "recordId" = p_id;
  DELETE FROM ops.quotation WHERE "id" = p_id;
  RETURN true;
END
$fn$;
ALTER FUNCTION ops.import_undo_quotation(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION ops.import_undo_quotation(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops.import_undo_quotation(uuid) TO ops_app;

COMMIT;
