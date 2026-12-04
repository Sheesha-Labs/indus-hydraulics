-- S33-T01 · Reports: cached report insights (one row per report, period, scope and data hash, so the same data never
-- pays for a second model call) and the report settings. Every report threshold lives in these rows; the views read
-- them, nothing in code or SQL holds a default. Owner-only, awaiting sign-off. Idempotent.

BEGIN;

CREATE TABLE IF NOT EXISTS ops.report_insight (
  "id"            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "report"        TEXT NOT NULL CHECK ("report" IN ('winloss', 'pipeline', 'overdue')),
  "periodKey"     TEXT NOT NULL,
  "scopeKey"      TEXT NOT NULL,
  "dataHash"      TEXT NOT NULL,
  "facts"         JSONB NOT NULL,
  "insights"      JSONB NOT NULL,
  "aiCallId"      UUID,
  "promptVersion" TEXT NOT NULL,
  "createdAt"     TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT report_insight_key UNIQUE ("report", "periodKey", "scopeKey", "dataHash")
);
ALTER TABLE ops.report_insight ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'report_insight' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.report_insight TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON ops.report_insight TO ops_app;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('reports.sla', '{"supplierRfq":{"basis":"reply_by","graceWorkingDays":0},"quotationNotSent":{"afterWorkingDaysFromLastSupplierQuote":2},"linesToReview":{"afterWorkingHours":4},"callback":{"afterWorkingHours":1},"proposalWaiting":{"afterWorkingHours":8},"advanceUnpaid":{"afterDaysFromProforma":7},"invoice":{"basis":"due_date"},"inspectionRelease":{"afterWorkingDaysFromScheduled":1}}', 0, true, 'awaiting', now()),
  ('reports.sla_target_pct', '{"targetPct":90}', 0, true, 'awaiting', now()),
  ('reports.stage_probabilities', '{"enquiry":10,"sourcing":25,"quotes_in":40,"quoted":55,"negotiation":75}', 0, true, 'awaiting', now()),
  ('reports.lapse_after_days', '{"days":30}', 0, true, 'awaiting', now()),
  ('reports.currency', '{"code":"USD"}', 0, true, 'awaiting', now()),
  ('reports.zoho_stale_minutes', '{"minutes":60}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
