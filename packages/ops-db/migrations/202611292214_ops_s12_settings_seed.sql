-- Indus Operations · S12 · settings defaults for supplier RFQs (open items P05/P10, all awaiting sign-off)
--
--   rfq.reply_by          reply-by = the earlier of send + 3 UAE working days and the client deadline − 2 working
--                         days; one working day more for suppliers in the listed countries; never before send + 1.
--   rfq.validity          the price validity asked for, at least 45 days.
--   rfq.shortlist         at most 5 known suppliers proposed per trade group.
--   rfq.opened_tracking   off: Ops never tracks opens unless the Owner turns it on (Mailboxes › Sending rules).
--
-- ON CONFLICT DO NOTHING: a value the Owner changed is kept.

BEGIN;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('rfq.reply_by', '{"workingDays":3,"beforeClientDeadline":2,"extraDaysCountries":["CN","JP"]}', 0, true, 'awaiting', now()),
  ('rfq.validity', '{"minDays":45}', 0, true, 'awaiting', now()),
  ('rfq.shortlist', '{"maxPerGroup":5}', 0, true, 'awaiting', now()),
  ('rfq.opened_tracking', '{"enabled":false}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
