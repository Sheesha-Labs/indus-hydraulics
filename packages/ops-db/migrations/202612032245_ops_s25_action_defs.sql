-- S25 (board 42): two system actions an inspection hold raises, each Draft and ask from the order's own threads.
--   inspection_certificate_query  purchase@ in the PO thread: the certificates that failed the check, asking for
--                                 corrected ones (no client identity: the identifier check runs)
--   client_tpi_notice             sales@ in the client's thread: the inspection is on hold and a new date follows
--                                 (no supplier name or reference: the reverse identifier check runs)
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
   'draft_and_ask', 'draft_and_ask', 'draft_and_ask', 4, '42', 'awaiting')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."autopilot_setting" ("actionKey", "level", "rules", "version", "updatedAt")
VALUES
  ('inspection_certificate_query', 'draft_and_ask', '{}', 0, now()),
  ('client_tpi_notice', 'draft_and_ask', '{}', 0, now())
ON CONFLICT ("actionKey") DO NOTHING;

COMMIT;
