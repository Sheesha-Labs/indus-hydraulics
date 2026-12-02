-- Indus Operations · S17 · pricing and the client quotation (C12, C13, C37, C38; boards 106, 107, 154–157, 161)
--
-- quotation
--   fxSnapshot            the CBUAE rates the quotation was priced on ({rates, rateDate, source}); ops.fx.reprice.check
--                         compares later rates with it (board 161)
--   roundingRule          the rule the prices were rounded with (from the client profile or Settings), for Why?
--   globalMarginPct       the Pricing slider; lines without a person's own margin follow it
--   stampMode             'stamp' or 'no_stamp' (the Owner chose "Make without stamp", 161)
--   creditHoldAckById/At  "Send although the client is on credit hold" (Owner)
--   validityRiskAckById/At "Send as is · Risk noted" when supplier prices lapse first (161)
--   approvedWithWarningsById/At  the price guard's "Approve with warnings" (155), logged
--   basisHash             what the send card was built on (quotation, lines, price guard run)
--   termsDiffer           clauses that differ from the client's RFQ terms, and the client's own price schedule
--   priceGuardRunAt       when the guard last ran
-- quotation_line
--   floorException, floorReason, floorApprovedById   below the margin floor, decided by the Owner (161: once)
--   marginManual          a person set this line's margin or rate; the slider leaves it alone
--   costUnitQuote         the landed unit in the quotation currency (internal)
--   roundedFrom           the unit sell before commercial rounding
--   lastPriceToClient     {unitPrice, currency, date, outcome, ref} of the same part to this client
--   suggestionEvidence    {basis, quotes, won, avgPct, band, valueBand, flags}
--
-- Internal columns are never selected for client output (ClientSafe* types, ADR-13). Idempotent.

BEGIN;

ALTER TABLE ops.quotation
  ADD COLUMN IF NOT EXISTS "fxSnapshot"               jsonb,
  ADD COLUMN IF NOT EXISTS "roundingRule"             jsonb,
  ADD COLUMN IF NOT EXISTS "globalMarginPct"          numeric(9, 4),
  ADD COLUMN IF NOT EXISTS "stampMode"                text NOT NULL DEFAULT 'stamp',
  ADD COLUMN IF NOT EXISTS "creditHoldAckById"        uuid REFERENCES ops."user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "creditHoldAckAt"          timestamptz(3),
  ADD COLUMN IF NOT EXISTS "validityRiskAckById"      uuid REFERENCES ops."user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "validityRiskAckAt"        timestamptz(3),
  ADD COLUMN IF NOT EXISTS "approvedWithWarningsById" uuid REFERENCES ops."user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "approvedWithWarningsAt"   timestamptz(3),
  ADD COLUMN IF NOT EXISTS "basisHash"                text,
  ADD COLUMN IF NOT EXISTS "termsDiffer"              jsonb,
  ADD COLUMN IF NOT EXISTS "priceGuardRunAt"          timestamptz(3);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quotation_stamp_mode') THEN
    ALTER TABLE ops.quotation
      ADD CONSTRAINT quotation_stamp_mode CHECK ("stampMode" IN ('stamp', 'no_stamp'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quotation_global_margin_range') THEN
    ALTER TABLE ops.quotation
      ADD CONSTRAINT quotation_global_margin_range
      CHECK ("globalMarginPct" IS NULL OR ("globalMarginPct" >= 0 AND "globalMarginPct" < 100));
  END IF;
END $$;

ALTER TABLE ops.quotation_line
  ADD COLUMN IF NOT EXISTS "floorException"     boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "floorReason"        text,
  ADD COLUMN IF NOT EXISTS "floorApprovedById"  uuid REFERENCES ops."user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "marginManual"       boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "costUnitQuote"      numeric(18, 4),
  ADD COLUMN IF NOT EXISTS "roundedFrom"        numeric(18, 4),
  ADD COLUMN IF NOT EXISTS "lastPriceToClient"  jsonb,
  ADD COLUMN IF NOT EXISTS "suggestionEvidence" jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quotation_line_floor_reason') THEN
    ALTER TABLE ops.quotation_line
      ADD CONSTRAINT quotation_line_floor_reason
      CHECK (NOT "floorException" OR ("floorReason" IS NOT NULL AND "floorApprovedById" IS NOT NULL));
  END IF;
END $$;

-- The reprice check and Pricing read the open quotations of an enquiry.
CREATE INDEX IF NOT EXISTS quotation_open_status_idx
  ON ops.quotation ("status", "updatedAt") WHERE "status" IN ('draft', 'awaiting_approval');

COMMIT;
