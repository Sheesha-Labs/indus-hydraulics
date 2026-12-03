-- S26 (boards 44, 46, 73): settings defaults, each awaiting the Owner's sign-off (the accountant for invoices).
--   documents.client_pack  a maker's own certificate may carry the maker's name (allow_maker); a distributor's
--                          letterhead blocks the pack until a maker copy arrives or KB overrides with a reason
--   invoices               the advance as a negative line "Less advance received INDUS/PI{n}"; the Zoho scopes the
--                          Owner grants by incremental consent after deploy
--   profit                 carrying cost 6% a year on money tied up in the order

BEGIN;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('documents.client_pack', '{"certificateMakerNames":"allow_maker"}', 0, true, 'awaiting', now()),
  ('invoices', '{"advanceDeduction":"negative_line","zohoScopes":["ZohoBooks.invoices.ALL","ZohoBooks.creditnotes.ALL"]}', 0, true, 'awaiting', now()),
  ('profit', '{"carryingCostPct":6}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
