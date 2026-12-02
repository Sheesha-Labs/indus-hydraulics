-- Indus Operations · S16 · settings and wording for Compare (awaiting the Owner's sign-off)
--
--   compare.staleness    locked FX older than 24 h shows the "rates locked … ago" banner on Compare (board 153);
--                        a quote older than 30 days (or past its validity) is stale.
--   supplier_price_ask   "Ask for better price" (S16-T06, boards 151 and 107): in the supplier's own RFQ thread from
--                        purchase@; only our RFQ ref and the supplier's own item numbers, never the client.
--
-- Wording only; code fills {placeholders} ({target} is empty or one sentence the Owner typed). No company is named
-- except Indus itself. ON CONFLICT DO NOTHING keeps any value or wording the Owner has changed.

BEGIN;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('compare.staleness', '{"fxStaleHours":24,"staleQuoteDays":30}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."email_template"
  ("key", "label", "mailboxRole", "subjectTemplate", "bodyTemplate", "variables", "signoffStatus", "updatedAt")
VALUES
  ('supplier_price_ask', 'Supplier · ask for a better price', 'supplier', 'RE: {original_subject}',
   E'{salutation}\n\nThank you for your quotation against {rfq_ref}. We are close to a decision; could you review your best price for the following?\n\n{lines}\n\n{target}We would be grateful for your reply by {reply_by}.',
   ARRAY['salutation', 'original_subject', 'rfq_ref', 'lines', 'target', 'reply_by'],
   'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
