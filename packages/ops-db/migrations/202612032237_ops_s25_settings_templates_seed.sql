-- S25 (boards 41, 42, 43, 72): content for production chasing, inspection holds, freight and split shipments.
-- Every row awaits the Owner's sign-off.
--
--   email_template   production_status_ask (#29 weekly), production_chase (#29 after no reply),
--                    forwarder_request (no client name, PO, quotation number or price), forwarder_booking,
--                    client_split_consent, client_tpi_notice, inspection_certificate_query
--   settings_entry   production: status ask on Tuesdays, ask on a slip over 3 days, call after 2 unanswered
--                    chases, at risk within 7 days of the latest ready date;
--                    freight: missing insurance priced at 0.3%, forwarders reply within 2 working days, the
--                    forwarder identity rule (requests carry no client identity; the booking may name the
--                    consignee and delivery address, never the client PO, quotation or a price)

BEGIN;

INSERT INTO "ops"."email_template"
  ("key", "label", "mailboxRole", "subjectTemplate", "bodyTemplate", "variables", "signoffStatus", "updatedAt")
VALUES
  ('production_status_ask', 'Supplier · weekly status request (#29)', 'supplier',
   '{original_subject}',
   E'Dear {contact_first_name},\n\nCould you let us know the status of our purchase order {po_number} and confirm the ready date{photos_clause}?\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'po_number', 'photos_clause', 'owner_name'],
   'awaiting', now()),
  ('production_chase', 'Supplier · ready-date chase (#29)', 'supplier',
   '{original_subject}',
   E'Dear {contact_first_name},\n\nFurther to our message below, we still need the status and ready date of our purchase order {po_number}. Our delivery commitment depends on it; please reply today.\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'po_number', 'owner_name'],
   'awaiting', now()),
  ('forwarder_request', 'Forwarder · freight quotation request', 'supplier',
   'Freight quotation · {route} · {mode}',
   E'Dear {contact_first_name},\n\nPlease quote for the following shipment:\n\n{cargo}\n\nFrom {origin} to {destination}, {incoterm}. Ready for collection about {ready_date}.\n\nPlease state transit time, validity and what is included (insurance, customs, documents).\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'route', 'mode', 'cargo', 'origin', 'destination', 'incoterm', 'ready_date', 'owner_name'],
   'awaiting', now()),
  ('forwarder_booking', 'Forwarder · booking confirmation', 'supplier',
   '{original_subject}',
   E'Dear {contact_first_name},\n\nWe confirm your quotation {forwarder_ref}. Please book the collection from {origin} on {ready_date} for delivery to:\n\n{consignee}\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'forwarder_ref', 'origin', 'ready_date', 'consignee', 'owner_name'],
   'awaiting', now()),
  ('client_split_consent', 'Client · split shipment consent', 'client',
   'RE: {original_subject}',
   E'Dear {contact_first_name},\n\nTo keep your delivery date for most of the order {client_po}, we propose to ship {lines_a} now and {lines_b} by {date_b}. {extra_freight_sentence}\n\nCould you confirm that a part shipment is acceptable?\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'client_po', 'lines_a', 'lines_b', 'date_b', 'extra_freight_sentence', 'owner_name'],
   'awaiting', now()),
  ('client_tpi_notice', 'Client · inspection on hold', 'client',
   'RE: {original_subject}',
   E'Dear {contact_first_name},\n\nThe inspection for your order {client_po} is on hold while the manufacturer completes {items}. We will confirm the new inspection date.\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'client_po', 'items', 'owner_name'],
   'awaiting', now()),
  ('inspection_certificate_query', 'Supplier · corrected certificates (inspection hold)', 'supplier',
   '{original_subject}',
   E'Dear {contact_first_name},\n\nThe inspection of our purchase order {po_number} is on hold because of the certificates:\n\n{issues}\n\nPlease send corrected certificates, and confirm when the goods can be presented again.\n\nKind regards,\n{owner_name}',
   ARRAY['contact_first_name', 'original_subject', 'po_number', 'issues', 'owner_name'],
   'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('production', '{"statusWeekday":"TUE","slipAskDays":3,"unansweredChasesBeforeCall":2,"atRiskBufferDays":7}', 0, true, 'awaiting', now()),
  ('freight', '{"missingInsurancePct":0.3,"requestReplyWorkingDays":2,"defaultTransitDays":{"sea_lcl":30,"sea_fcl":28,"air_consolidation":7,"air_express":3,"road":5,"courier":4},"bookingMayNameConsignee":true,"extraShipmentPct":50}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
