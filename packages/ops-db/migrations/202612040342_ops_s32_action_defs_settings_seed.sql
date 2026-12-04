-- S32: the five tender actions are seeded by the S03 catalogue (levels kept); this file only checks they exist and
-- aligns labels and rule text. The TQ-{nn} sequence already exists (S01 reference seed). Settings (awaiting
-- sign-off, open item P16 and the bid-pack decision):
--   tenders  submission lead, plan offsets, no chasing before award, chaser offsets, incomplete-pack rule, alert hours

BEGIN;

DO $$
DECLARE k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['tender_plan','tender_requirements','tender_query_draft','approved_makes_check','bid_pack'] LOOP
    IF NOT EXISTS (SELECT 1 FROM ops.autopilot_action_def WHERE key = k) THEN
      RAISE EXCEPTION 'S32: autopilot action % is missing (seeded by S03-T06)', k;
    END IF;
  END LOOP;
END $$;

UPDATE ops.autopilot_action_def SET label = 'Plan tender backwards' WHERE key = 'tender_plan' AND label <> 'Plan tender backwards';
UPDATE ops.autopilot_action_def SET label = 'Draft technical queries' WHERE key = 'tender_query_draft' AND label <> 'Draft technical queries';
UPDATE ops.autopilot_action_def SET label = 'Assemble bid pack',
       "ruleText" = 'Builds the pack and the record. It never submits and cannot log in to portals.'
 WHERE key = 'bid_pack';

INSERT INTO ops.number_sequence ("key", "label", "pattern", "scopeKind", "updatedAt")
VALUES ('tender_query', 'Technical query', 'TQ-{nn}', 'parent', now())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('tenders', '{"submissionLeadWorkingDays":1,"planOffsets":{"internal_review":1,"compare_and_price":1,"supplier_reply_by":1,"supplier_rfqs_out":3},"noChasingBeforeAward":true,"chaserOffsetsWorkingDays":[-1,0],"incompletePackRule":"warn","closingDayAlertHours":24}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
