-- S22 (assistant-actions rows 21, 22, 24, 25; boards 69 and 29): the one new action, supplier_not_chosen_notice
-- (orders, Draft and ask ×3, never above Draft and ask; position 148 = 101 + its SYSTEM_KEYS index). #21, #22, #24,
-- #25 and log_call_follow_up exist since the S03 catalogue seed; asserted here, inserted nowhere else.

BEGIN;

DO $$
DECLARE k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['follow_up_reminders', 'follow_up_emails', 'recognise_client_po', 'ack_po_receipt', 'log_call_follow_up'] LOOP
    IF NOT EXISTS (SELECT 1 FROM ops.autopilot_action_def WHERE key = k) THEN
      RAISE EXCEPTION 'S22 expects action % from the S03 catalogue seed', k;
    END IF;
  END LOOP;
END $$;

INSERT INTO "ops"."autopilot_action_def"
  ("key", "group", "label", "description", "ruleText", "position", "configurable", "lockedLevel", "maxLevel",
   "defaultCareful", "defaultBalanced", "defaultHandsOff", "minutesSaved", "originBoard", "signoffStatus")
VALUES
  ('supplier_not_chosen_notice', 'orders', 'Tell suppliers they were not chosen',
   'An enquiry won with other suppliers, or lost · Drafts a short note from purchase@ in each RFQ thread',
   'Never names the client, the winner or anyone''s price; always waits for a person', 148, true, NULL, 'draft_and_ask',
   'draft_and_ask', 'draft_and_ask', 'draft_and_ask', 2, '69', 'awaiting')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."autopilot_setting" ("actionKey", "level", "rules", "version", "updatedAt")
VALUES ('supplier_not_chosen_notice', 'draft_and_ask', '{}', 0, now())
ON CONFLICT ("actionKey") DO NOTHING;

COMMIT;
