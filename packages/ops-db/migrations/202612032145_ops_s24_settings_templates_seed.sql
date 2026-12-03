-- S24 (boards 38, 40, 70, 71, 194): content for order documents, advance reminders and supplier POs. Every row
-- awaits the Owner's sign-off (seeded once; edited in Settings, never by a deploy).
--
--   email_template   order_ack_cover (#26), advance_reminder (#27), supplier_po_cover (#28),
--                    supplier_ack_query (ask a supplier to correct its acknowledgement), client_deviation_request
--   settings_entry   orders: advance reminders on working days 0 / 7 / 14, release supplier POs at 95% of the
--                    advance, supplier acknowledgement due in 3 working days, approve-all on the won bundle
--                    excludes supplier POs (decision §9.3)

BEGIN;

INSERT INTO "ops"."email_template"
  ("key", "label", "mailboxRole", "subjectTemplate", "bodyTemplate", "variables", "signoffStatus", "updatedAt")
VALUES
  ('order_ack_cover', 'Client · order acknowledgement and proforma (#26)', 'client',
   'RE: {original_subject}',
   E'Dear {contact_first_name},\n\nThank you for your purchase order {client_po}. Please find attached our order acknowledgement {oa_number}{pi_sentence}.\n\n{delivery_sentence}\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'client_po', 'oa_number', 'pi_sentence', 'delivery_sentence', 'owner_name'],
   'awaiting', now()),
  ('advance_reminder', 'Client · advance payment reminder (#27)', 'client',
   'RE: {original_subject}',
   E'Dear {contact_first_name},\n\nA kind reminder of our proforma invoice {pi_number} for the advance on your order {client_po}: {currency} {advance_amount}. We start production on receipt.\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'pi_number', 'client_po', 'currency', 'advance_amount', 'owner_name'],
   'awaiting', now()),
  ('supplier_po_cover', 'Supplier · purchase order (#28)', 'supplier',
   '{original_subject}',
   E'Dear {contact_first_name},\n\nFurther to your offer {supplier_quote_ref}, please find attached our purchase order {po_number}. Kindly acknowledge it within {ack_days} working days with your order confirmation and proforma invoice.\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'supplier_quote_ref', 'po_number', 'ack_days', 'owner_name'],
   'awaiting', now()),
  ('supplier_ack_query', 'Supplier · please correct your acknowledgement', 'supplier',
   '{original_subject}',
   E'Dear {contact_first_name},\n\nThank you for your acknowledgement of our purchase order {po_number}. It differs from the order on the following:\n\n{differences}\n\nCould you please correct it, or confirm the order as placed?\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'po_number', 'differences', 'owner_name'],
   'awaiting', now()),
  ('client_deviation_request', 'Client · accept a change from your order', 'client',
   'RE: {original_subject}',
   E'Dear {contact_first_name},\n\nRegarding your order {client_po}: {differences}\n\nCould you confirm that this is acceptable?\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'client_po', 'differences', 'owner_name'],
   'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('orders',
   '{"advanceReminderDays":[0,7,14],"advanceReleasePct":95,"supplierAckWorkingDays":3,"bundleApproveAllExcludes":["supplier_po"]}',
   0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
