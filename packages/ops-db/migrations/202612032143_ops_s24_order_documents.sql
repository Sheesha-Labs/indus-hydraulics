-- S24 (boards 38, 40, 70, 71, 194): order documents and reminders.
--
--   order               termsSnapshot (the terms as acknowledged), plannedFreightDays, plannedInspectionDays
--   order_match_issue   options (the resolutions offered), chainCell (the grid cell on board 71)
--   ops.reminder_step   one planned step of a reminder sequence (advance day 0 / 7 / 14 …): unique per
--                       (sequence, subject, step); status planned → proposed → sent | skipped | cancelled
-- RLS on with the ops_app policy; ops_app SELECT, INSERT, UPDATE.

BEGIN;

ALTER TABLE ops."order"
  ADD COLUMN IF NOT EXISTS "termsSnapshot" jsonb,
  ADD COLUMN IF NOT EXISTS "plannedFreightDays" int,
  ADD COLUMN IF NOT EXISTS "plannedInspectionDays" int;

ALTER TABLE ops.order_match_issue
  ADD COLUMN IF NOT EXISTS "options" jsonb,
  ADD COLUMN IF NOT EXISTS "chainCell" text;

CREATE TABLE IF NOT EXISTS ops.reminder_step (
  "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "sequence"    text NOT NULL,
  "subjectType" ops."RecordType" NOT NULL,
  "subjectId"   uuid NOT NULL,
  "step"        text NOT NULL,
  "dueOn"       date NOT NULL,
  "status"      text NOT NULL DEFAULT 'planned'
                CHECK ("status" IN ('planned', 'proposed', 'sent', 'skipped', 'cancelled')),
  "actionId"    uuid,
  "createdAt"   timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE ("sequence", "subjectId", "step")
);
CREATE INDEX IF NOT EXISTS reminder_step_due_idx ON ops.reminder_step ("status", "dueOn");

ALTER TABLE ops.reminder_step ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'reminder_step' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.reminder_step TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.reminder_step TO ops_app;

COMMIT;
