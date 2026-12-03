-- S22-T01 (P13, P15; assistant-actions rows 21, 22, 24, 25; board 67): follow-up content and one new action.
--
--   follow_up_cadence   New client, Active (default), Key account, Tender. steps = { anchor, touches, after } in
--                       working days after the quotation is sent (or the award date for a tender). Proposed defaults
--                       for the Owner to confirm (the handoff fixes only "cadence by client stage" and "never chase
--                       validity"). Rows have no sign-off column: they are confirmed with the templates below.
--   email_template      follow_up_client (#22), po_receipt_ack (#25), supplier_not_chosen, po_query_client;
--                       all awaiting sign-off. None mentions validity, expiry or a deadline.
--   settings_entry      pipeline.probability: probability by client status and on sending; awaiting sign-off.
-- The new action (supplier_not_chosen_notice) is in the sprint's own action_defs file.
-- Idempotent: ON CONFLICT DO NOTHING (a row someone edited in Settings is never overwritten).

BEGIN;

INSERT INTO "ops"."follow_up_cadence" ("name", "steps", "isDefault") VALUES
  ('New client',
   '{"anchor":"sent","touches":[{"afterWorkingDays":3,"kind":"reminder_to_user"},{"afterWorkingDays":8,"kind":"reminder_to_user"},{"afterWorkingDays":8,"kind":"email_to_client"},{"afterWorkingDays":15,"kind":"reminder_to_user"},{"afterWorkingDays":15,"kind":"email_to_client"}],"after":{"everyWorkingDays":15,"maxMore":4,"thenTask":true}}',
   false),
  ('Active',
   '{"anchor":"sent","touches":[{"afterWorkingDays":5,"kind":"reminder_to_user"},{"afterWorkingDays":12,"kind":"reminder_to_user"},{"afterWorkingDays":12,"kind":"email_to_client"}],"after":{"everyWorkingDays":20,"maxMore":null,"thenTask":false}}',
   true),
  ('Key account',
   '{"anchor":"sent","touches":[{"afterWorkingDays":7,"kind":"reminder_to_user"},{"afterWorkingDays":21,"kind":"reminder_to_user"}],"after":{"everyWorkingDays":21,"maxMore":null,"thenTask":false}}',
   false),
  ('Tender',
   '{"anchor":"award","touches":[{"afterWorkingDays":0,"kind":"reminder_to_user"},{"afterWorkingDays":5,"kind":"reminder_to_user"}],"after":null}',
   false)
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "ops"."email_template"
  ("key", "label", "mailboxRole", "subjectTemplate", "bodyTemplate", "variables", "signoffStatus", "updatedAt")
VALUES
  ('follow_up_client', 'Client follow-up after a quotation (#22)', 'client',
   '{original_subject}',
   E'Dear {contact_first_name},\n\nI wanted to check in on our quotation {quotation_number} of {sent_date}{client_ref_clause}. Is there anything you need from us to take it forward, such as a technical point, a drawing or a change to the scope?\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'quotation_number', 'sent_date', 'client_ref_clause', 'owner_name'],
   'awaiting', now()),
  ('po_receipt_ack', 'Client PO · receipt (#25)', 'client',
   '{original_subject}',
   E'Dear {contact_first_name},\n\nThank you, we have received your purchase order {po_number} and will confirm it within 1 working day.\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'po_number', 'owner_name'],
   'awaiting', now()),
  ('supplier_not_chosen', 'Supplier · not chosen this time', 'supplier',
   '{original_subject}',
   E'Dear {contact_first_name},\n\nThank you for your offer against our enquiry {rfq_ref}. On this occasion we have not proceeded with it. We appreciate the time you took and look forward to working with you on the next one.\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'rfq_ref', 'owner_name'],
   'awaiting', now()),
  ('po_query_client', 'Client PO · a question before we confirm', 'client',
   '{original_subject}',
   E'Dear {contact_first_name},\n\nThank you for your purchase order {po_number}. Before we confirm it, could you help us with the following:\n\n{query_items}\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'po_number', 'query_items', 'owner_name'],
   'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('pipeline.probability',
   '{"onSend":20,"byClientStatus":{"received":20,"technical_review":30,"evaluating":30,"still_deciding":30,"budget_approval":50,"asked_for_changes":50,"asked_for_discount":55,"counter_offer":55,"shortlisted":60,"po_to_follow":85,"po_received":100,"no_reply":10}}',
   0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
