-- Indus Operations · S19 · website intake (C25, ADR-03, ADR-23; boards 233–238)
--
-- ops.intake_event_inbox     the website outbox public.ops_intake_event, as Operations may see it: SELECT, and UPDATE of
--                            "consumedAt" / "consumerRef" only (claiming a row). Owned by postgres; ops_app has no
--                            right on the public table itself (C25).
-- ops.intake_route_status    the website's route (admin · both · ops), read-only until the S21 cutover switch.
-- ops.intake_test_event()    SECURITY DEFINER: one flagged test row in the outbox ("Send a test submission", board 235),
--                            in the ops schema so ops_app needs no right on public.
-- ops.intake_monitor         one row: intake health (live · not reaching) and the last test submission.
-- website_submission         kind, spam score, refused attachments, the call-back / duplicate / lead / client it became,
--                            isTest, why a payload was refused; deliveryId now holds the outbox event id.
-- callback_request           afterHours, lastAlertAt, noAnswerCount, outcome (spoke · no_answer · wrong_number · spam),
--                            the submission it came from, the client company and contact it matched.
--
-- Run after packages/db/migrations/202612022204_ops_intake_outbox.sql (the outbox and the route column). Idempotent.

BEGIN;

CREATE OR REPLACE VIEW ops.intake_event_inbox AS
  SELECT "id", "kind", "schemaVersion", "sourceTable", "sourceId", "payload", "createdAt", "consumedAt", "consumerRef"
  FROM public."ops_intake_event";
ALTER VIEW ops.intake_event_inbox OWNER TO postgres;
REVOKE ALL ON ops.intake_event_inbox FROM PUBLIC;
GRANT SELECT ON ops.intake_event_inbox TO ops_app;
GRANT UPDATE ("consumedAt", "consumerRef") ON ops.intake_event_inbox TO ops_app;

CREATE OR REPLACE VIEW ops.intake_route_status AS
  SELECT "intakeRoute" AS route FROM public."store_settings" LIMIT 1;
ALTER VIEW ops.intake_route_status OWNER TO postgres;
REVOKE ALL ON ops.intake_route_status FROM PUBLIC;
GRANT SELECT ON ops.intake_route_status TO ops_app;

CREATE OR REPLACE FUNCTION ops.intake_test_event() RETURNS uuid
  LANGUAGE sql SECURITY DEFINER SET search_path = ops, public, pg_temp AS $$
  INSERT INTO public."ops_intake_event" ("kind", "sourceTable", "sourceId", "payload")
  VALUES (
    'website_rfq', 'test', gen_random_uuid()::text,
    jsonb_build_object(
      'v', 1, 'kind', 'website_rfq', 'form', 'contact', 'test', true,
      'contact', jsonb_build_object('name', 'Test submission', 'email', 'test@example.invalid'),
      'lines', '[]'::jsonb, 'attachments', '[]'::jsonb, 'page', '{}'::jsonb, 'campaign', '{}'::jsonb,
      'legacy', jsonb_build_object('table', 'rfqs', 'id', 'test')
    )
  )
  RETURNING "id"
$$;
ALTER FUNCTION ops.intake_test_event() OWNER TO postgres;
REVOKE ALL ON FUNCTION ops.intake_test_event() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops.intake_test_event() TO ops_app;

CREATE TABLE IF NOT EXISTS ops.intake_monitor (
  "id"           integer PRIMARY KEY DEFAULT 1 CHECK ("id" = 1),
  "health"       text NOT NULL DEFAULT 'live' CHECK ("health" IN ('live', 'not_reaching')),
  "since"        timestamptz(3),
  "lastTestAt"   timestamptz(3),
  "lastTestOkAt" timestamptz(3),
  "updatedAt"    timestamptz(3) NOT NULL DEFAULT now()
);
INSERT INTO ops.intake_monitor ("id") VALUES (1) ON CONFLICT ("id") DO NOTHING;
ALTER TABLE ops.intake_monitor ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'intake_monitor' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.intake_monitor AS PERMISSIVE FOR ALL TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, UPDATE ON ops.intake_monitor TO ops_app;

ALTER TABLE ops.website_submission
  ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'website_rfq',
  ADD COLUMN IF NOT EXISTS "spamScore" numeric(5,2),
  ADD COLUMN IF NOT EXISTS "attachmentsRefused" jsonb,
  ADD COLUMN IF NOT EXISTS "callbackRequestId" uuid REFERENCES ops.callback_request ("id"),
  ADD COLUMN IF NOT EXISTS "duplicateOfEnquiryId" uuid REFERENCES ops.enquiry ("id"),
  ADD COLUMN IF NOT EXISTS "leadId" uuid REFERENCES ops.lead ("id"),
  ADD COLUMN IF NOT EXISTS "companyId" uuid REFERENCES ops.company ("id"),
  ADD COLUMN IF NOT EXISTS "contactId" uuid REFERENCES ops.contact ("id"),
  ADD COLUMN IF NOT EXISTS "isTest" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "rejectReason" text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'website_submission_kind_chk') THEN
    ALTER TABLE ops.website_submission
      ADD CONSTRAINT website_submission_kind_chk CHECK ("kind" IN ('website_rfq', 'callback'));
  END IF;
END $$;

ALTER TABLE ops.callback_request
  ADD COLUMN IF NOT EXISTS "afterHours" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "lastAlertAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS "noAnswerCount" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "outcome" text,
  ADD COLUMN IF NOT EXISTS "websiteSubmissionId" uuid REFERENCES ops.website_submission ("id"),
  ADD COLUMN IF NOT EXISTS "companyId" uuid REFERENCES ops.company ("id"),
  ADD COLUMN IF NOT EXISTS "contactId" uuid REFERENCES ops.contact ("id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'callback_request_outcome_chk') THEN
    ALTER TABLE ops.callback_request
      ADD CONSTRAINT callback_request_outcome_chk
      CHECK ("outcome" IS NULL OR "outcome" IN ('spoke', 'no_answer', 'wrong_number', 'spam'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "website_submission_kind_receivedAt_idx" ON ops.website_submission ("kind", "receivedAt" DESC);
CREATE INDEX IF NOT EXISTS "callback_request_receivedAt_idx" ON ops.callback_request ("receivedAt" DESC);

COMMIT;
