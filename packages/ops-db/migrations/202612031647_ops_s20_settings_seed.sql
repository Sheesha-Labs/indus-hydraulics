-- Indus Operations · S20 · history import and Zoho Books settings (awaiting the Owner's sign-off; P07, ADR-17)
--
--   history_import               the default range (24 months) and the one-time AI budget (USD 25), outside the
--                                monthly cap. A job stores its own budget when it is created.
--   history_import.never_import  addresses and domains whose threads are never read in full, never stored, never
--                                counted by address and never shown in review (owner only; the Helper sees a count).
--   zoho                         push mode (dry_run until S21: payloads are built, checked and logged, nothing is
--                                sent) and the daily call allowance (2,000 until the Zoho plan is confirmed).
--
-- ON CONFLICT DO NOTHING keeps anything the Owner has changed.

BEGIN;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('history_import', '{"monthsDefault":24,"budgetUsd":25}', 0, true, 'awaiting', now()),
  ('history_import.never_import', '{"addresses":[],"domains":[]}', 0, true, 'awaiting', now()),
  ('zoho', '{"pushMode":"dry_run","dailyCallLimit":2000}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
