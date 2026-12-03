-- S24 (board 40): system action `match_payment` (money, Suggest ×3): a Zoho payment that cannot be matched to an
-- order's proforma is a Review card for a person. Asserts #26, #27, #28 and capture_supplier_ack_proforma exist.

BEGIN;

DO $$
DECLARE k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['order_ack_proforma', 'advance_reminders', 'supplier_pos', 'capture_supplier_ack_proforma'] LOOP
    IF NOT EXISTS (SELECT 1 FROM ops.autopilot_action_def WHERE key = k) THEN
      RAISE EXCEPTION 'S24 expects action % from the S03 catalogue seed', k;
    END IF;
  END LOOP;
END $$;

INSERT INTO "ops"."autopilot_action_def"
  ("key", "group", "label", "description", "ruleText", "position", "configurable", "lockedLevel", "maxLevel",
   "defaultCareful", "defaultBalanced", "defaultHandsOff", "minutesSaved", "originBoard", "signoffStatus")
VALUES
  ('match_payment', 'money', 'Match a client payment',
   'A client payment from Zoho Books that names no proforma or order · Suggests the order it belongs to',
   'Never records a payment against an order on its own', 149, true, NULL, 'suggest',
   'suggest', 'suggest', 'suggest', 3, '40', 'awaiting')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."autopilot_setting" ("actionKey", "level", "rules", "version", "updatedAt")
VALUES ('match_payment', 'suggest', '{}', 0, now())
ON CONFLICT ("actionKey") DO NOTHING;

COMMIT;
