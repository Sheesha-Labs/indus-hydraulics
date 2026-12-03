-- Indus Operations · S19 · website intake settings and visitor emails (awaiting the Owner's sign-off; P27, C26)
--
--   intake.callback   the call-back promise: 60 working minutes, and its wording ("We'll call you back within one
--                     working hour."); the website popup keeps its own copy until a later website change reads it;
--                     an RFQ and a call-back from the same visitor within 30 minutes are one enquiry
--   intake.spam       the spam filter: off · standard · strict
--   intake.alerts     "form not reaching Operations" after 10 minutes of unconsumed rows; who is told (in-app), and
--                     whether the Owner also gets an email
--   intake.sources    the storefront's private bucket Operations may copy enquiry attachments from (never written in
--                     Ops code, ADR-21) and the sender address the X-Indus-Intake link trusts on the website alert email
--   intake.visitor    "a quotation or a question within 2 working days" in the visitor acknowledgement, and the
--                     question a website RFQ with nothing to quote gets (#7)
--   visitor.sender    visitor mail from no-reply@indushydraulics.com, replies to the sales mailbox (C26)
--   email templates   visitor_rfq_received, visitor_callback_confirmed, visitor_callback_missed: every phone, address
--                     and company name is a merge field from Settings › Company, never a literal here
--
-- callback_follow_up is the "After the call" email from sales@ (log_call_follow_up, Draft and ask, S19-T04).
--
-- The duplicate window (7 days), the call-back alert (45 minutes) and the upload cap (20 MB) stay in `intake` (S03).
-- ON CONFLICT DO NOTHING keeps anything the Owner has changed.

BEGIN;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('intake.callback', '{"promiseMinutes":60,"promiseWording":"We''ll call you back within one working hour.","mergeMinutes":30}', 0, true, 'awaiting', now()),
  ('intake.spam', '{"filter":"standard"}', 0, true, 'awaiting', now()),
  ('intake.alerts', '{"silenceMinutes":10,"recipients":["owner","helper"],"email":false}', 0, true, 'awaiting', now()),
  ('intake.sources', '{"buckets":["product-documents"],"alertSenders":["sales@indushydraulics.com"]}', 0, true, 'awaiting', now()),
  ('intake.visitor', '{"replyWithinWorkingDays":2,"noLinesQuestion":"Could you send the part numbers, or photos of the nameplates, of what you need? With those we can quote."}', 0, true, 'awaiting', now()),
  ('visitor.sender', '{"from":"Indus Hydraulics <no-reply@indushydraulics.com>","replyTo":"sales@indushydraulics.me","mode":"no_reply"}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."email_template"
  ("key", "label", "mailboxRole", "subjectTemplate", "bodyTemplate", "variables", "signoffStatus", "updatedAt")
VALUES
  ('visitor_rfq_received', 'Website visitor · RFQ received', NULL,
   'We have your request · {enquiry_ref}',
   E'Dear {visitor_name},\n\nThank you for your request for quotation. Your reference is {enquiry_ref}.\n\nWe will reply with a quotation or a question within {reply_within_working_days} working days. If anything is urgent, call us on {company_phone}.{attachment_sentence}\n\n{company_name}\n{sales_address}',
   ARRAY['visitor_name', 'enquiry_ref', 'reply_within_working_days', 'attachment_sentence', 'company_phone', 'company_name', 'sales_address'],
   'awaiting', now()),
  ('visitor_callback_confirmed', 'Website visitor · call-back confirmed', NULL,
   'We will call you back',
   E'Dear {visitor_name},\n\nThank you for asking us to call you. {due_sentence}\n\nIf you would rather write, reply to this email and it reaches our sales team.\n\nKind regards,\n{company_name}',
   ARRAY['visitor_name', 'due_sentence', 'company_name'],
   'awaiting', now()),
  ('visitor_callback_missed', 'Website visitor · we tried to call you', NULL,
   'We tried to call you',
   E'Dear {visitor_name},\n\nWe tried to call you on {visitor_phone} but could not reach you. Reply to this email with a good time to call, or call us on {company_phone}.\n\nKind regards,\n{company_name}',
   ARRAY['visitor_name', 'visitor_phone', 'company_phone', 'company_name'],
   'awaiting', now()),
  ('callback_follow_up', 'Call-back · follow-up after the call', 'client',
   'Following our call · {company_name}',
   E'{salutation}\n\nThank you for speaking with us today about {interest}. We will come back to you shortly; in the meantime, reply to this email with part numbers, drawings or nameplate photos at any time.\n\nKind regards,\n{company_name}',
   ARRAY['salutation', 'interest', 'company_name'],
   'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
