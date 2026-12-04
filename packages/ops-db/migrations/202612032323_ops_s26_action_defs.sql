-- S26 (board 44): system action request_shipping_document (orders, Draft and ask ×3, max Draft and ask, position 154):
-- a missing supplier document is asked for from purchase@ in the supplier PO's thread (identifier check), a missing
-- freight document from purchase@ in the forwarder's booking thread (forwarder_booking mode). Asserts #30
-- document_checklist_reminders and capture_pod exist.

BEGIN;

DO $$
DECLARE k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['document_checklist_reminders', 'capture_pod'] LOOP
    IF NOT EXISTS (SELECT 1 FROM ops.autopilot_action_def WHERE key = k) THEN
      RAISE EXCEPTION 'S26 expects action % from the S03 catalogue seed', k;
    END IF;
  END LOOP;
END $$;

INSERT INTO "ops"."autopilot_action_def"
  ("key", "group", "label", "description", "ruleText", "position", "configurable", "lockedLevel", "maxLevel",
   "defaultCareful", "defaultBalanced", "defaultHandsOff", "minutesSaved", "originBoard", "signoffStatus")
VALUES
  ('request_shipping_document', 'orders', 'Ask for a missing shipping document',
   'A supplier or freight document missing on the Documents tab · Drafts the request from purchase@ in the PO or booking thread',
   'Never names the client to a supplier, nor its PO or a price to a forwarder; always waits for a person', 154, true, NULL, 'draft_and_ask',
   'draft_and_ask', 'draft_and_ask', 'draft_and_ask', 3, '44', 'awaiting')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."autopilot_setting" ("actionKey", "level", "rules", "version", "updatedAt")
VALUES ('request_shipping_document', 'draft_and_ask', '{}', 0, now())
ON CONFLICT ("actionKey") DO NOTHING;

COMMIT;
