-- S27b (boards 46, 203, 206): the cover emails the money screens send, each awaiting sign-off (KB; the accountant
-- for the month pack). Filled by code from the record; the amounts, numbers and dates are inserted, never written
-- by the model.
--   invoice_cover      the tax invoice from sales@ in the client's thread (board 46)
--   credit_note_cover  a credit note against an invoice (board 46)
--   month_pack         the month pack to the accountant from the system sender, Reply-To sales@ (board 206)

BEGIN;

INSERT INTO "ops"."email_template"
  ("key", "label", "mailboxRole", "subjectTemplate", "bodyTemplate", "variables", "signoffStatus", "updatedAt")
VALUES
  ('invoice_cover', 'Client · tax invoice', 'client',
   'RE: {original_subject}',
   E'Dear {contact_first_name},\n\nPlease find attached our tax invoice {invoice_number} against your order {client_po}{dn_sentence}.\n\nAmount due: {currency} {amount_due}, by {due_date}.{advance_sentence}\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'invoice_number', 'client_po', 'dn_sentence', 'currency', 'amount_due', 'due_date', 'advance_sentence', 'owner_name'],
   'awaiting', now()),
  ('credit_note_cover', 'Client · credit note', 'client',
   'RE: {original_subject}',
   E'Dear {contact_first_name},\n\nPlease find attached our credit note {credit_note_number} against invoice {invoice_number}, {currency} {amount}.\n\n{reason}\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'credit_note_number', 'invoice_number', 'currency', 'amount', 'reason', 'owner_name'],
   'awaiting', now()),
  ('month_pack', 'Accountant · month pack', NULL,
   'Month pack · {month_label} · {company_name}',
   E'Dear accountant,\n\nThe month pack for {month_label} is attached: invoices, credit notes, payments received, supplier bills and payments, order profit and FX differences, with the issued invoices and credit notes.\n\n{checklist}\n\n{gaps_sentence}\n\nKind regards,\n{owner_name}',
   ARRAY['month_label', 'company_name', 'checklist', 'gaps_sentence', 'owner_name'],
   'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
