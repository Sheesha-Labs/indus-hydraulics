-- S21-T01 (ADR-26; board 237): the cutover checklist's sign-off columns and its seven steps.
--
-- checklist_item gains who signed a step off and when (an ownerOnly step marked done by the Helper stays
-- "Awaiting sign-off" until the Owner signs), the evidence a step was marked done with (text or links), the
-- exact rollback SQL for the steps that have one (run by hand, never automated) and when it was started.
-- Seven 'cutover' rows with the board's labels; numbering (2) and admin_screens (7) are Owner sign-off.
-- Idempotent: ADD COLUMN IF NOT EXISTS; INSERT … ON CONFLICT DO NOTHING (a re-run never resets a step).

BEGIN;

ALTER TABLE "ops"."checklist_item"
  ADD COLUMN IF NOT EXISTS "signedOffById" UUID,
  ADD COLUMN IF NOT EXISTS "signedOffAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "evidence" JSONB,
  ADD COLUMN IF NOT EXISTS "rollbackSql" TEXT,
  ADD COLUMN IF NOT EXISTS "startedAt" TIMESTAMPTZ(3);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'checklist_item_signedOffById_fkey') THEN
    ALTER TABLE "ops"."checklist_item" ADD CONSTRAINT "checklist_item_signedOffById_fkey"
      FOREIGN KEY ("signedOffById") REFERENCES "ops"."user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'checklist_item_signoff_pair_chk') THEN
    ALTER TABLE "ops"."checklist_item" ADD CONSTRAINT "checklist_item_signoff_pair_chk"
      CHECK (("signedOffById" IS NULL) = ("signedOffAt" IS NULL));
  END IF;
END $$;

INSERT INTO "ops"."checklist_item" ("checklist", "key", "label", "position", "ownerOnly", "rollbackNote", "rollbackSql") VALUES
  ('cutover', 'coverage', 'Operations covers enquiry → quotation', 1, false,
    'Nothing to undo: Operations keeps working while the website admin carries on.', NULL),
  ('cutover', 'numbering', 'INDUS/Q next number confirmed', 2, true,
    'Before the website admin issues quotations again, drop the three freeze triggers and move its counter above every INDUS/Q Operations has issued, so no number is issued twice.',
    E'-- Run by hand as the database owner, in one transaction. Replace <NEXT> with the next INDUS/Q Operations would issue.\nBEGIN;\nDROP TRIGGER IF EXISTS quotes_numbering_moved ON public.quotes;\nDROP TRIGGER IF EXISTS enquiries_numbering_moved ON public.enquiries;\nDROP TRIGGER IF EXISTS counters_numbering_moved ON public.counters;\nUPDATE public.counters SET value = <NEXT> - 26386 - 1 WHERE scope = ''quote'';\nCOMMIT;'),
  ('cutover', 'legacy_import', 'Old admin records imported and reviewed', 3, false,
    'Undo the import from History import › Summary; records someone has changed since are kept.', NULL),
  ('cutover', 'intake_switch', 'Website form and call-back switched; test received', 4, false,
    'Roll back intake on this page (or run the SQL): website forms and call-backs go to the old admin again. Submissions already queued for Operations stay queued and are replayed when you switch back.',
    E'-- Run by hand only if the console is unreachable. The reason is recorded on the intake route.\nSELECT ops.set_intake_route(''admin'', ''Rolled back by hand: <reason>'');'),
  ('cutover', 'admin_menu', 'Old admin “Operations” menu removed', 5, false,
    'Revert the storefront commit that removed the menu; the old pages come back with it.', NULL),
  ('cutover', 'quote_crons', 'Old quote-expiry emails switched off', 6, false,
    'Revert the storefront commit that removed the quote-expiry functions from the website Inngest registry.', NULL),
  ('cutover', 'admin_screens', 'Old admin screens retired', 7, true,
    'Revert the storefront commit; the deleted code is in git history.', NULL)
ON CONFLICT ("checklist", "key") DO NOTHING;

COMMIT;
