-- S25 (board 42): two system actions an inspection hold raises, each Draft and ask from the order's own threads.
--   inspection_certificate_query  purchase@ in the PO thread: the certificates that failed the check, asking for
--                                 corrected ones (no client identity: the identifier check runs)
--   client_tpi_notice             sales@ in the client's thread: the inspection is on hold and a new date follows
--                                 (no supplier name or reference: the reverse identifier check runs)
--   book_freight                  (board 43) purchase@ in the forwarder's quote thread: pickups, cargo, consignee and
--                                 delivery address (forwarder_booking mode: no client PO, quotation or price)
--   client_split_consent          (board 72) sales@ in the client's thread: ship the ready lines first? (reverse check)
-- Asserts check_certificates exists.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ops.autopilot_action_def WHERE key = 'check_certificates') THEN
    RAISE EXCEPTION 'S25 expects action check_certificates from the S03 catalogue seed';
  END IF;
END $$;

INSERT INTO "ops"."autopilot_action_def"
  ("key", "group", "label", "description", "ruleText", "position", "configurable", "lockedLevel", "maxLevel",
   "defaultCareful", "defaultBalanced", "defaultHandsOff", "minutesSaved", "originBoard", "signoffStatus")
VALUES
  ('inspection_certificate_query', 'orders', 'Ask a supplier for corrected certificates',
   'An inspection on hold for its certificates · Drafts the request from purchase@ in the PO thread',
   'Never names the client; always waits for a person', 150, true, NULL, 'draft_and_ask',
   'draft_and_ask', 'draft_and_ask', 'draft_and_ask', 4, '42', 'awaiting'),
  ('client_tpi_notice', 'orders', 'Tell the client an inspection is on hold',
   'An inspection on hold · Drafts the note to the client''s inspector from sales@ in the client''s thread',
   'Never names the supplier or its reference; always waits for a person', 151, true, NULL, 'draft_and_ask',
   'draft_and_ask', 'draft_and_ask', 'draft_and_ask', 4, '42', 'awaiting'),
  ('book_freight', 'orders', 'Book freight with a forwarder',
   'A freight quote chosen on the Freight tab · Drafts the booking from purchase@ in that forwarder''s quote thread',
   'Never names the client PO, quotation or a price; below the margin floor only the Owner approves', 152, true, NULL, 'draft_and_ask',
   'draft_and_ask', 'draft_and_ask', 'draft_and_ask', 5, '43', 'awaiting'),
  ('client_split_consent', 'orders', 'Ask the client to accept a part shipment',
   'A split proposed while the client PO and the OA are silent · Drafts the request from sales@ in the client''s thread',
   'Never names a supplier, its reference or a cost; always waits for a person', 153, true, NULL, 'draft_and_ask',
   'draft_and_ask', 'draft_and_ask', 'draft_and_ask', 5, '72', 'awaiting')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."autopilot_setting" ("actionKey", "level", "rules", "version", "updatedAt")
VALUES
  ('inspection_certificate_query', 'draft_and_ask', '{}', 0, now()),
  ('client_tpi_notice', 'draft_and_ask', '{}', 0, now()),
  ('book_freight', 'draft_and_ask', '{}', 0, now()),
  ('client_split_consent', 'draft_and_ask', '{}', 0, now())
ON CONFLICT ("actionKey") DO NOTHING;

COMMIT;
