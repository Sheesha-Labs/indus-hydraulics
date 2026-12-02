-- The website → Indus Operations outbox (S19, C25, ADR-23). Every storefront
-- enquiry form and the call-back popup insert one row here in the SAME
-- transaction as their own rows (rfqs, callback_leads) once
-- `store_settings."intakeRoute"` is not 'admin'; Operations reads the rows
-- through its own view `ops.intake_event_inbox` and marks each consumed.
--
-- `payload` is the @indus/intake WebsiteSubmissionV1 document; `sourceTable`
-- and `sourceId` name the legacy row, so a row can never be written twice for
-- the same enquiry or call-back. RLS is on with no policies: the PostgREST
-- roles see nothing, and only the postgres-owned Ops view reads it.
--
-- `intakeRoute` (the architecture's store_settings.intake_route) decides who
-- answers the visitor: 'admin' today (the website alone), 'both' for the dark
-- run (Operations records everything, the website still acknowledges), 'ops'
-- after the S21 cutover. It defaults to 'admin', so the storefront behaves
-- exactly as before until someone flips it.
--
-- Additive: a new table, a new column with a default. Safe to apply before
-- the code ships, and the deployed code ignores both.

CREATE TABLE IF NOT EXISTS "ops_intake_event" (
  "id"            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "kind"          TEXT NOT NULL CHECK ("kind" IN ('website_rfq', 'callback')),
  "schemaVersion" INTEGER NOT NULL DEFAULT 1,
  "sourceTable"   TEXT NOT NULL,
  "sourceId"      TEXT NOT NULL,
  "payload"       JSONB NOT NULL,
  "createdAt"     TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "consumedAt"    TIMESTAMPTZ(3),
  "consumerRef"   TEXT
);

CREATE INDEX IF NOT EXISTS "ops_intake_event_unconsumed_idx"
  ON "ops_intake_event" ("createdAt") WHERE "consumedAt" IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "ops_intake_event_source_uq"
  ON "ops_intake_event" ("sourceTable", "sourceId");

ALTER TABLE "ops_intake_event" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON "ops_intake_event" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON "ops_intake_event" FROM authenticated';
  END IF;
END $$;

ALTER TABLE "store_settings"
  ADD COLUMN IF NOT EXISTS "intakeRoute" TEXT NOT NULL DEFAULT 'admin';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_settings_intake_route_chk') THEN
    ALTER TABLE "store_settings"
      ADD CONSTRAINT "store_settings_intake_route_chk" CHECK ("intakeRoute" IN ('admin', 'both', 'ops'));
  END IF;
END $$;
