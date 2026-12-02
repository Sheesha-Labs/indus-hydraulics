-- Indus Operations · S17 · settings and wording for Pricing and the client quotation (awaiting the Owner's sign-off)
--
--   quotation.defaults   validity of a new quotation (30 days, C37)
--   pricing.guard        the price guard's band against the last price quoted to the same client (board 106: +3.7%
--                        warns; board 155: +0.9% is clear) — 2%
--   quotation_cover      the cover email of a client quotation (P05 106, board 157): from sales@ in the client's
--                        thread, no prices in the body beyond the attachment; code fills every {placeholder}
--
-- pricing.defaults (margin 18, floor 12, hard minimum 5, AED rounding 5 / 10 above 5,000, guard ±25) and
-- fx.repriceThresholdPct (2) were seeded with the settings defaults (202611231305) and are reused, not repeated.
-- The quotation sending rule (sales@, client thread, 5-minute hold) was seeded with the reference data.
-- No company is named except Indus itself. ON CONFLICT DO NOTHING keeps anything the Owner has changed.

BEGIN;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('quotation.defaults', '{"validityDays":30}', 0, true, 'awaiting', now()),
  ('pricing.guard', '{"lastPriceWarnPct":2}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."email_template"
  ("key", "label", "mailboxRole", "subjectTemplate", "bodyTemplate", "variables", "signoffStatus", "updatedAt")
VALUES
  ('quotation_cover', 'Client · quotation cover email', 'client', 'RE: {original_subject}',
   E'Dear {contact_first_name},\n\nThank you for your enquiry. Please find attached our quotation {quotation_number} covering {line_summary}.{to_follow_sentence}\n\nThe quotation is valid until {valid_until}. Please let us know if you have any questions.\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'quotation_number', 'line_summary', 'to_follow_sentence', 'valid_until', 'owner_name'],
   'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
