-- S28 (boards 195-201): two system actions (added to §4.6, coverage gap G6).
--   order_exception_email       (155) every drafted exception email, client or supplier; a person approves each
--   capture_supplier_documents  (156) supplier invoices, packing lists and certificates read after dispatch
-- Asserts claim_draft and cancel_reissue_document exist (S03-T06 catalogue seed).

BEGIN;

DO $$
DECLARE k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['claim_draft', 'cancel_reissue_document'] LOOP
    IF NOT EXISTS (SELECT 1 FROM ops.autopilot_action_def WHERE key = k) THEN
      RAISE EXCEPTION 'S28 expects action % from the S03 catalogue seed', k;
    END IF;
  END LOOP;
END $$;

INSERT INTO "ops"."autopilot_action_def"
  ("key", "group", "label", "description", "ruleText", "position", "configurable", "lockedLevel", "maxLevel",
   "defaultCareful", "defaultBalanced", "defaultHandsOff", "minutesSaved", "originBoard", "signoffStatus")
VALUES
  ('order_exception_email', 'orders', 'Exception emails',
   'An order exception (collection, failed inspection, a supplier who cannot deliver, a client change, a claim) · Drafts the client and supplier emails',
   'Drafts the client and supplier emails on an order exception; a person approves each one', 155, true, NULL, 'draft_and_ask',
   'draft_and_ask', 'draft_and_ask', 'draft_and_ask', 5, '195', 'awaiting'),
  ('capture_supplier_documents', 'orders', 'Capture supplier documents',
   'A supplier invoice, packing list or certificate after dispatch · Reads it and checks it against the PO',
   'Never pays and never changes a PO; a mismatch waits for a person', 156, true, NULL, NULL,
   'draft_and_ask', 'do_and_tell', 'do_and_tell', 3, '200', 'awaiting')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."autopilot_setting" ("actionKey", "level", "rules", "version", "updatedAt")
VALUES
  ('order_exception_email', 'draft_and_ask', '{}', 0, now()),
  ('capture_supplier_documents', 'draft_and_ask', '{}', 0, now())
ON CONFLICT ("actionKey") DO NOTHING;

COMMIT;
