-- Indus Operations · S12-T04 · supplier RFQ email templates (open item P05, all awaiting the Owner's sign-off)
--
--   supplier_rfq                the subject for a multi-line RFQ and the cover email (board 135)
--   supplier_rfq_single_line    the subject when the RFQ has one line
--   supplier_rfq_zh_line        the line added under the opener when the language is English + Chinese
--   supplier_rfq_generic_opener the opener when no page on the supplier's own site can be cited
--
-- Wording only; code fills {placeholders}. No company is named except Indus itself. ON CONFLICT DO NOTHING keeps
-- any wording the Owner has changed.

BEGIN;

INSERT INTO "ops"."email_template"
  ("key", "label", "mailboxRole", "subjectTemplate", "bodyTemplate", "variables", "signoffStatus", "updatedAt")
VALUES
  ('supplier_rfq', 'Supplier RFQ · cover email', 'supplier',
   'RFQ {rfq_ref} — {group_name} · {line_count} lines · reply by {reply_by}',
   E'{salutation}\n\n{opener}\n{zh_line}\n\nPlease quote the following for delivery to Dubai, UAE:\n\n{lines_table}\n\nPlease include, for each line:\n- stock or production, with the lead time;\n- unit price and total in {currency};\n- {port_line}\n- the certification you can supply;\n- price validity of at least {validity_days} days;\n- country of origin;\n- whether you are an authorised distributor for the Middle East.\n{alternative_make_line}\n{target_price_line}\n\nPlease reply by {reply_by}, quoting our reference {rfq_ref} on all correspondence.',
   ARRAY['salutation', 'opener', 'zh_line', 'lines_table', 'currency', 'port_line', 'validity_days', 'alternative_make_line', 'target_price_line', 'reply_by', 'rfq_ref', 'group_name', 'line_count'],
   'awaiting', now()),
  ('supplier_rfq_single_line', 'Supplier RFQ · subject for one line', 'supplier',
   'RFQ {rfq_ref} — {first_line} — {qty} {uom}',
   '',
   ARRAY['rfq_ref', 'first_line', 'qty', 'uom'], 'awaiting', now()),
  ('supplier_rfq_zh_line', 'Supplier RFQ · Chinese line', 'supplier',
   '',
   '欢迎以英文或中文回复报价。',
   ARRAY[]::text[], 'awaiting', now()),
  ('supplier_rfq_generic_opener', 'Supplier RFQ · generic opener', 'supplier',
   '',
   'We are an industrial and oilfield equipment supplier based in Dubai.',
   ARRAY[]::text[], 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
