-- Indus Operations · S35-T02 · board 225 empty states as help content (content in the database)
--
--   help_article kind empty_state, slug empty.<key>: one row per EMPTY_KEYS entry (packages/ops-core/src/ui/
--   empty-keys.ts). Title and body are the copy the page shows; the action stays in code (a route, not copy).
--   Seeded rows await the Owner's sign-off (ADR-28). ON CONFLICT DO NOTHING keeps every console edit.

BEGIN;

INSERT INTO "ops"."help_article" ("slug", "section", "title", "body", "kind", "pageKeys", "position", "signoffStatus", "published", "updatedAt") VALUES
  ('empty.today', 'empty', 'Today', 'Your day starts here: what needs you, what came in, what is late. It fills from your mail as soon as the import finishes.', 'empty_state', ARRAY['today'], 0, 'awaiting', true, now()),
  ('empty.review_all_clear', 'empty', 'Review · all clear', 'Nothing is waiting for you. Proposals from the Assistant appear here.', 'empty_state', ARRAY['review'], 1, 'awaiting', true, now()),
  ('empty.mail', 'empty', 'Mail', 'sales@ and purchase@ appear here once connected.', 'empty_state', ARRAY['mail/[folder]'], 2, 'awaiting', true, now()),
  ('empty.enquiries', 'empty', 'Enquiries', 'Every client enquiry appears here automatically from sales@ and the website.', 'empty_state', ARRAY['enquiries'], 3, 'awaiting', true, now()),
  ('empty.quotations', 'empty', 'Quotations', 'Quotations you send from Operations appear here, with Zoho history after the import.', 'empty_state', ARRAY['quotations'], 4, 'awaiting', true, now()),
  ('empty.orders', 'empty', 'Orders', 'Orders appear here when a client PO arrives on a quotation.', 'empty_state', ARRAY['orders'], 5, 'awaiting', true, now()),
  ('empty.suppliers', 'empty', 'Suppliers', 'Suppliers appear automatically from purchase@, or when the Assistant finds new ones.', 'empty_state', ARRAY['suppliers'], 6, 'awaiting', true, now()),
  ('empty.clients', 'empty', 'Clients', 'Clients appear automatically from your mail and Zoho contacts.', 'empty_state', ARRAY['clients'], 7, 'awaiting', true, now()),
  ('empty.parts', 'empty', 'Parts', 'Every part number asked for or quoted is remembered here.', 'empty_state', ARRAY['parts'], 8, 'awaiting', true, now()),
  ('empty.reports', 'empty', 'Reports', 'Reports start when there are a few weeks of enquiries and quotations.', 'empty_state', ARRAY['reports/winloss'], 9, 'awaiting', true, now()),
  ('empty.enquiry_lines', 'empty', 'No lines yet', 'Lines appear when the Assistant reads the client’s email or attachment.', 'empty_state', ARRAY['enquiries/[ref]/lines'], 10, 'awaiting', true, now()),
  ('empty.enquiry_suppliers', 'empty', 'No lines to find suppliers for', 'Suppliers are proposed for each trade group once the enquiry has lines.', 'empty_state', ARRAY['enquiries/[ref]/suppliers'], 11, 'awaiting', true, now()),
  ('empty.enquiry_rfqs', 'empty', 'No RFQs yet', 'RFQs are drafted for each trade group once suppliers are chosen.', 'empty_state', ARRAY['enquiries/[ref]/rfqs'], 12, 'awaiting', true, now()),
  ('empty.enquiry_questions', 'empty', 'No questions to the client', 'When a line cannot be sourced until the client answers (trim, scope, connection), ask here: only those lines wait, the rest go to suppliers.', 'empty_state', ARRAY['enquiries/[ref]/questions'], 13, 'awaiting', true, now()),
  ('empty.enquiry_compare', 'empty', 'No supplier quotes yet', 'Quotes appear here side by side as suppliers reply to the RFQs.', 'empty_state', ARRAY['enquiries/[ref]/compare'], 14, 'awaiting', true, now()),
  ('empty.enquiry_deviations', 'empty', 'No deviations', 'Deviations appear when an offer differs from what the client asked for.', 'empty_state', ARRAY['enquiries/[ref]/deviations'], 15, 'awaiting', true, now()),
  ('empty.enquiry_follow_up', 'empty', 'No quotation sent yet', 'Follow-up starts once a quotation has been sent to the client.', 'empty_state', ARRAY['enquiries/[ref]/activity'], 16, 'awaiting', true, now()),
  ('empty.order_confirmation', 'empty', 'Nothing to confirm yet', 'The order acknowledgement and the proforma are drafted when the order is reviewed.', 'empty_state', ARRAY['orders/[ref]/confirmation'], 17, 'awaiting', true, now()),
  ('empty.order_advance', 'empty', 'No advance requested yet', 'The advance request, the client’s payment and its match to the bank appear here once the proforma is sent.', 'empty_state', ARRAY['orders/[ref]/advance'], 18, 'awaiting', true, now()),
  ('empty.order_suppliers', 'empty', 'No supplier POs yet', 'Supplier POs are drafted from the selected quotes and held until the advance is received.', 'empty_state', ARRAY['orders/[ref]/suppliers'], 19, 'awaiting', true, now()),
  ('empty.order_inspection', 'empty', 'No inspection booked', 'Inspection bookings and reports appear here when the order needs a third-party inspection.', 'empty_state', ARRAY['orders/[ref]/inspection'], 20, 'awaiting', true, now()),
  ('empty.order_freight', 'empty', 'No freight yet', 'Freight quotes and the booking appear here when the goods are ready.', 'empty_state', ARRAY['orders/[ref]/freight'], 21, 'awaiting', true, now()),
  ('empty.order_documents', 'empty', 'No shipping documents yet', 'The documents the client asked for are tracked here, with what is still missing.', 'empty_state', ARRAY['orders/[ref]/documents'], 22, 'awaiting', true, now()),
  ('empty.order_delivery', 'empty', 'Not delivered yet', 'Delivery, the client’s receipt and any claim appear here once the goods ship.', 'empty_state', ARRAY['orders/[ref]/delivery'], 23, 'awaiting', true, now()),
  ('empty.order_invoices', 'empty', 'No invoices yet', 'Tax invoices and payments against this order appear here after delivery.', 'empty_state', ARRAY['orders/[ref]/invoices'], 24, 'awaiting', true, now()),
  ('empty.order_profit', 'empty', 'No costs recorded yet', 'Revenue, costs and the margin as earned appear here as costs are recorded.', 'empty_state', ARRAY['orders/[ref]/profit'], 25, 'awaiting', true, now()),
  ('empty.callbacks', 'empty', 'No call-backs waiting', 'Call-back requests from the website and your mail appear here.', 'empty_state', ARRAY['callbacks'], 26, 'awaiting', true, now()),
  ('empty.leads', 'empty', 'No leads yet', 'Leads appear when someone asks a question that is not yet an enquiry.', 'empty_state', ARRAY['enquiries/leads'], 27, 'awaiting', true, now()),
  ('empty.intake', 'empty', 'Nothing waiting', 'Files you drop here, and enquiries read from mail, queue here until a person confirms their lines.', 'empty_state', ARRAY['enquiries/intake'], 28, 'awaiting', true, now()),
  ('empty.notifications', 'empty', 'No notifications', 'Alerts about late replies, failed sends and things only you can decide appear here.', 'empty_state', ARRAY['notifications'], 29, 'awaiting', true, now()),
  ('empty.overdue', 'empty', 'Nothing is overdue', 'Everything is within its time. New items appear here when a reply, quotation, call-back or invoice runs late.', 'empty_state', ARRAY['reports/overdue'], 30, 'awaiting', true, now()),
  ('empty.assistant_log', 'empty', 'No Assistant actions yet', 'Every action the Assistant takes is recorded here and cannot be edited.', 'empty_state', ARRAY['assistant/log'], 31, 'awaiting', true, now()),
  ('empty.assistant_learned', 'empty', 'Nothing learned yet', 'What the Assistant learns from your edits and decisions appears here for you to keep or undo.', 'empty_state', ARRAY['assistant/learned'], 32, 'awaiting', true, now())
ON CONFLICT ("slug") DO NOTHING;

COMMIT;
