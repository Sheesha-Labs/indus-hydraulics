-- Indus Operations · S15 · settings and wording for supplier quote capture and the FX lock (open item P11, all
-- awaiting the Owner's sign-off)
--
--   fx.cbuae                     the public Central Bank of the UAE exchange-rates page fetched at the `fx` setting's
--                                times (06:00, 08:00, 10:00 Asia/Dubai, S03), and the generic user agent sent with it.
--   fx.sanity                    the USD peg and its tolerance, the largest day-on-day move kept without a person, and
--                                how many working days old a rate may be when a quote locks to it.
--   capture.rules                auto-confirm only when every line is Sure; escalate the capture to the larger model
--                                above 15 pages or 20 % Unsure values.
--   supplier_query_open_copy     the attachment is password-protected: an open copy, please.
--   supplier_query_currency      which currency is this price in?
--   supplier_query_clearer_copy  the copy is hard to read: a clearer one, please.
--   supplier_query_question      one question about the quotation (board 143 "Ask the supplier" options).
--
-- Wording only; code fills {placeholders} and never leaves one unfilled. No company is named except Indus itself.
-- ON CONFLICT DO NOTHING keeps any value or wording the Owner has changed.

BEGIN;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('fx.cbuae',
   '{"url":"https://www.centralbank.ae/en/forex-eibor/exchange-rates/","userAgent":"IndusOperations/1.0","timeoutMs":15000}',
   0, true, 'awaiting', now()),
  ('fx.sanity',
   '{"usdPeg":3.6725,"usdTolerance":0.01,"dayMoveMaxPct":10,"lockMaxAgeWorkingDays":5}',
   0, true, 'awaiting', now()),
  ('capture.rules',
   '{"autoConfirmRequireAllSure":true,"escalatePages":15,"escalateUnsurePct":20}',
   0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."email_template"
  ("key", "label", "mailboxRole", "subjectTemplate", "bodyTemplate", "variables", "signoffStatus", "updatedAt")
VALUES
  ('supplier_query_open_copy', 'Supplier query · open copy', 'supplier', 'RE: {original_subject}',
   E'{salutation}\n\nThank you for your quotation. {files} is password-protected and we cannot open it; could you send an open copy?',
   ARRAY['salutation', 'original_subject', 'files'],
   'awaiting', now()),
  ('supplier_query_currency', 'Supplier query · currency', 'supplier', 'RE: {original_subject}',
   E'{salutation}\n\nThank you for your quotation. Could you confirm the currency of the following?\n\n{lines}',
   ARRAY['salutation', 'original_subject', 'lines'],
   'awaiting', now()),
  ('supplier_query_clearer_copy', 'Supplier query · clearer copy', 'supplier', 'RE: {original_subject}',
   E'{salutation}\n\nThank you for your quotation. Some values in {files} are hard to read; could you send a clearer copy of the quotation?',
   ARRAY['salutation', 'original_subject', 'files'],
   'awaiting', now()),
  ('supplier_query_question', 'Supplier query · question on the quotation', 'supplier', 'RE: {original_subject}',
   E'{salutation}\n\nThank you for your quotation. {lines}',
   ARRAY['salutation', 'original_subject', 'lines'],
   'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
