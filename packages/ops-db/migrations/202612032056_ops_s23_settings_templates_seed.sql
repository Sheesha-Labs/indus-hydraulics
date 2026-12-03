-- S23 (P13, P15; boards 24, 65, 158, 159, 170): content for revisions, partial quotations and supplier price holds.
-- Every row awaits the Owner's sign-off (seeded once; edited in Settings, never by a deploy).
--
--   email_template      client_revision_cover (R<n> cover, #20), client_supplementary_cover (#20),
--                       client_line_regret (client_line_give_up), supplier_hold_request (#23),
--                       supplier_hold_reminder (#23's one reminder). None chases a client about validity.
--   settings_entry      quotation.to_follow (give up after 10 working days, extend by 5);
--                       supplier_hold (one reminder after 2 working days; watch 7 days after sending).

BEGIN;

INSERT INTO "ops"."email_template"
  ("key", "label", "mailboxRole", "subjectTemplate", "bodyTemplate", "variables", "signoffStatus", "updatedAt")
VALUES
  ('client_revision_cover', 'Client quotation · revision cover (#20)', 'client',
   'RE: {original_subject}',
   E'Dear {contact_first_name},\n\nPlease find attached our revised quotation {quotation_number}, which supersedes {supersedes_number} and covers {line_summary}.{to_follow_sentence}{online_link_sentence}\n\nThe quotation is valid until {valid_until}. Please let us know if you have any questions.\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'quotation_number', 'supersedes_number', 'line_summary', 'to_follow_sentence', 'online_link_sentence', 'valid_until', 'owner_name'],
   'awaiting', now()),
  ('client_supplementary_cover', 'Client quotation · supplementary cover (#20)', 'client',
   'RE: {original_subject}',
   E'Dear {contact_first_name},\n\nFurther to our quotation {supplementary_of_number}, please find attached quotation {quotation_number} for {line_summary} that were to follow.{online_link_sentence}\n\nThe quotation is valid until {valid_until}. Please let us know if you have any questions.\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'quotation_number', 'supplementary_of_number', 'line_summary', 'online_link_sentence', 'valid_until', 'owner_name'],
   'awaiting', now()),
  ('client_line_regret', 'Client · a line to follow cannot be quoted', 'client',
   '{original_subject}',
   E'Dear {contact_first_name},\n\nFurther to our quotation {quotation_number}, we regret that we are unable to offer line {line_no} ({line_description}) on this occasion. The other lines of the quotation are unchanged.\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'quotation_number', 'line_no', 'line_description', 'owner_name'],
   'awaiting', now()),
  ('supplier_hold_request', 'Supplier · please hold your prices (#23)', 'supplier',
   '{original_subject}',
   E'Dear {contact_first_name},\n\nThank you for your offer {supplier_quote_ref} of {quote_date}. Our customer is still deciding, and we would be grateful if you could hold your prices for the following until {hold_until}:\n\n{lines_list}\n\nPlease confirm by return.\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'supplier_quote_ref', 'quote_date', 'lines_list', 'hold_until', 'owner_name'],
   'awaiting', now()),
  ('supplier_hold_reminder', 'Supplier · price hold reminder (#23)', 'supplier',
   '{original_subject}',
   E'Dear {contact_first_name},\n\nA gentle reminder of our request below: could you confirm that your prices on {supplier_quote_ref} stay valid until {hold_until}?\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'supplier_quote_ref', 'hold_until', 'owner_name'],
   'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('quotation.to_follow', '{"giveUpWorkingDays":10,"extendWorkingDays":5}', 0, true, 'awaiting', now()),
  ('supplier_hold', '{"reminderWorkingDays":2,"watchDaysAfterSend":7}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
