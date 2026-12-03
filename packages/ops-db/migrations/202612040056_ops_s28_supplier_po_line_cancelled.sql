-- S28 (board 197): a supplier that cannot deliver a line has it cancelled on the PO ("-C" cancellation document);
-- the PO stays for its other lines. cancelledQty is the part moved away (all of it, or the share a partial
-- re-source takes); cancelledAt is when the cancellation was decided.

BEGIN;

ALTER TABLE "ops"."supplier_po_line"
  ADD COLUMN IF NOT EXISTS "cancelledQty" NUMERIC(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMPTZ(3);

COMMIT;
