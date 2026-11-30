-- Indus Operations · S14 · chaser, change, withdrawal and question-relay wording, and the reply-by resume rule
-- (open items P04 chaser wording, P10 polite withdrawal, P05 client question; all awaiting the Owner's sign-off)
--
--   supplier_chaser_2         the second chaser (board 138 "Chaser 2 · in the same thread"); the S07 row
--                             `supplier_chaser` is the first, and board 99 previews it
--   supplier_chaser_3         the third and last chaser
--   supplier_rfq_change       an RFQ update after sending, to the affected suppliers only (board 139)
--   supplier_rfq_withdrawal   the polite note when an RFQ is withdrawn (board 140)
--   supplier_question_relay   supplier questions put to the client, names removed (board 108)
--   client_answer_share       the client's answer shared with every supplier on the line, as the same text
--   rfq.reply_by_resume       after a question is answered, reply-by resumes no sooner than 2 working days later
--
-- Wording only; code fills {placeholders} and never leaves one unfilled. No company is named except Indus itself.
-- Chaser timing is not here: it is the chase_suppliers Autopilot rules (board 99). ON CONFLICT DO NOTHING keeps
-- any wording the Owner has changed.

BEGIN;

INSERT INTO "ops"."email_template"
  ("key", "label", "mailboxRole", "subjectTemplate", "bodyTemplate", "variables", "signoffStatus", "updatedAt")
VALUES
  ('supplier_chaser_2', 'Supplier chaser · second', 'supplier', 'RE: RFQ {rfq_ref} — {group_name}',
   E'{salutation}\n\nA short follow-up on our RFQ {rfq_ref} of {sent_date} for {group_name} ({line_count}, below). {price_line}\n\n{lines_table}',
   ARRAY['salutation', 'rfq_ref', 'sent_date', 'group_name', 'line_count', 'price_line', 'lines_table'],
   'awaiting', now()),
  ('supplier_chaser_3', 'Supplier chaser · last', 'supplier', 'RE: RFQ {rfq_ref} — {group_name}',
   E'{salutation}\n\nA last follow-up on our RFQ {rfq_ref} of {sent_date} for {group_name}. If you will not be quoting, a one-line reply lets us close it on our side; a price for any line would still help.\n\n{lines_table}',
   ARRAY['salutation', 'rfq_ref', 'sent_date', 'group_name', 'lines_table'],
   'awaiting', now()),
  ('supplier_rfq_change', 'Supplier RFQ · update after sending', 'supplier', 'RE: {original_subject}',
   E'{salutation}\n\nFurther to our RFQ, {change_lines}\n\n{added_table}\n\nAll other lines are unchanged.',
   ARRAY['salutation', 'original_subject', 'change_lines', 'added_table'],
   'awaiting', now()),
  ('supplier_rfq_withdrawal', 'Supplier RFQ · polite withdrawal', 'supplier', 'RE: {original_subject}',
   E'{salutation}\n\n{reason_sentence} Thank you for your time on {rfq_ref}. We will be in touch on the next one.',
   ARRAY['salutation', 'original_subject', 'reason_sentence', 'rfq_ref'],
   'awaiting', now()),
  ('supplier_question_relay', 'Supplier questions · to the client', 'client', 'RE: {client_subject}',
   E'{salutation}\n\n{intro}\n\n{questions}\n\n{open_reminder}',
   ARRAY['salutation', 'client_subject', 'intro', 'questions', 'open_reminder'],
   'awaiting', now()),
  ('client_answer_share', 'Client answer · to suppliers', 'supplier', 'RE: {original_subject}',
   E'{salutation}\n\nFurther to your question on our RFQ {rfq_ref}, please note:\n\n{answer_block}\n\n{requote_line}',
   ARRAY['salutation', 'original_subject', 'rfq_ref', 'answer_block', 'requote_line'],
   'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES ('rfq.reply_by_resume', '{"minWorkingDays":2}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
