-- Freeze the website admin's INDUS/Q and ENQ allocators (Indus Operations cutover, S21-T02; ADR-15, ADR-26 step 2).
--
-- From the cutover on, Indus Operations issues every INDUS/Q quotation number and every ENQ enquiry number. Two
-- allocators must never run at once, so the old admin's are stopped here, in the database, where a missed code
-- path cannot get round them:
--   - BEFORE INSERT on public.quotes      "INDUS/Q numbering has moved to Indus Operations"
--   - BEFORE INSERT on public.enquiries   "Enquiry numbering has moved to Indus Operations"
--   - BEFORE INSERT OR UPDATE on public.counters for scope 'quote' or 'enquiry' (the legacy allocator is a Prisma
--     upsert, so both paths are covered). Scope 'rfq' is NOT frozen: in rollback mode the storefront still writes
--     legacy RFQs.
-- Operations checks these three triggers (ops.legacy_numbering_frozen()) before the Owner can seed INDUS/Q.
-- Idempotent (DROP TRIGGER IF EXISTS first). Holds no data. Applied by hand at the cutover, never before.
--
-- ROLLBACK (run by hand as the database owner, in one transaction; it is also on cutover checklist step 2).
-- Replace <NEXT> with the next INDUS/Q Operations would issue, so the legacy allocator cannot reissue a number
-- Operations used (INDUS/Q = 26386 + counter value; the allocator increments before it formats):
--   BEGIN;
--   DROP TRIGGER IF EXISTS quotes_numbering_moved ON public.quotes;
--   DROP TRIGGER IF EXISTS enquiries_numbering_moved ON public.enquiries;
--   DROP TRIGGER IF EXISTS counters_numbering_moved ON public.counters;
--   UPDATE public.counters SET value = <NEXT> - 26386 - 1 WHERE scope = 'quote';
--   COMMIT;
-- The ENQ series Operations issues was seeded above the admin's block, so the admin's ENQ counter needs no move.

BEGIN;

CREATE OR REPLACE FUNCTION public.raise_numbering_moved()
  RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '%', TG_ARGV[0] USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS quotes_numbering_moved ON public.quotes;
CREATE TRIGGER quotes_numbering_moved
  BEFORE INSERT ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.raise_numbering_moved('INDUS/Q numbering has moved to Indus Operations');

DROP TRIGGER IF EXISTS enquiries_numbering_moved ON public.enquiries;
CREATE TRIGGER enquiries_numbering_moved
  BEFORE INSERT ON public.enquiries
  FOR EACH ROW EXECUTE FUNCTION public.raise_numbering_moved('Enquiry numbering has moved to Indus Operations');

DROP TRIGGER IF EXISTS counters_numbering_moved ON public.counters;
CREATE TRIGGER counters_numbering_moved
  BEFORE INSERT OR UPDATE ON public.counters
  FOR EACH ROW WHEN (NEW.scope IN ('quote', 'enquiry'))
  EXECUTE FUNCTION public.raise_numbering_moved('Legacy quote and enquiry counters are frozen');

COMMIT;
