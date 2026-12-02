-- Indus Operations · S18 · client page settings and wording (awaiting the Owner's sign-off)
--
--   links.share_defaults   whether a newly issued document is shared online by default (P26): on for quotations,
--                          order acknowledgements and proformas; off for tax invoices, delivery notes and the order
--                          status page
--   links.public_host      D14, the host client links are written with: operations.indushydraulics.com (the default
--                          the plan proposed; docs.indushydraulics.com needs DNS, a Vercel alias and OPS_DOCS_HOST)
--   links.rate_limits      client page abuse limits (08 §6): submissions per link and per address an hour, upload
--                          URLs per link an hour, fresh-link requests per link a day
--   quotation_cover        gains {online_link_sentence} ("You can also view and accept it online: <url>", or empty
--                          when the card's "View online link" is off), only while the wording still awaits sign-off
--
-- Link expiry stays `links` (60 days, C20) and the upload cap stays `intake.maxUploadMb` (20 MB, C19): both were
-- seeded with the S03 defaults and are reused, not repeated. ON CONFLICT DO NOTHING keeps anything the Owner changed.

BEGIN;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('links.share_defaults', '{"quotation":true,"order_acknowledgement":true,"proforma_invoice":true,"tax_invoice":false,"delivery_note":false,"order_status":false}', 0, true, 'awaiting', now()),
  ('links.public_host', '{"host":"operations.indushydraulics.com"}', 0, true, 'awaiting', now()),
  ('links.rate_limits', '{"submitPerLinkPerHour":10,"submitPerIpPerHour":20,"uploadUrlPerLinkPerHour":12,"freshLinkPerLinkPerDay":3}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

UPDATE "ops"."email_template"
SET "bodyTemplate" = replace("bodyTemplate", '{to_follow_sentence}', '{to_follow_sentence}{online_link_sentence}'),
    "variables" = array_append("variables", 'online_link_sentence'),
    "updatedAt" = now()
WHERE "key" = 'quotation_cover'
  AND "signoffStatus" = 'awaiting'
  AND NOT ('online_link_sentence' = ANY ("variables"));

COMMIT;
