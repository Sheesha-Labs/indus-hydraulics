-- S23-T03/T05 (boards 65, 158, 170): validity per quotation and per line, supplier price holds, and the count of
-- "5 more working days" on a line to follow.
--
--   quotation.validityMode     single (one date) · per_line (lines print their own date) · shortened (our date
--                              moved to the earliest supplier lapse); validityRiskNote with the existing
--                              validityRiskAckById/At when the Owner sends as it is
--   quotation_line.validUntil  the line's own date when validityMode = per_line
--   supplier_quote             validUntilOriginal (kept when a hold extends validUntil), holdStatus none · asked ·
--                              extended · refused · max_validity, holdRequestedAt, holdRequestedUntil,
--                              maxValidityDays; index (status, validUntil) for the watch
--   enquiry_line.giveUpExtensions
-- Table-level grants to ops_app already cover the new columns.

BEGIN;

ALTER TABLE ops.quotation
  ADD COLUMN IF NOT EXISTS "validityMode" text NOT NULL DEFAULT 'single',
  ADD COLUMN IF NOT EXISTS "validityRiskNote" text;
DO $$ BEGIN
  ALTER TABLE ops.quotation ADD CONSTRAINT quotation_validity_mode
    CHECK ("validityMode" IN ('single', 'per_line', 'shortened'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE ops.quotation_line ADD COLUMN IF NOT EXISTS "validUntil" date;

ALTER TABLE ops.supplier_quote
  ADD COLUMN IF NOT EXISTS "validUntilOriginal" date,
  ADD COLUMN IF NOT EXISTS "holdStatus" text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS "holdRequestedAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS "holdRequestedUntil" date,
  ADD COLUMN IF NOT EXISTS "maxValidityDays" int;
DO $$ BEGIN
  ALTER TABLE ops.supplier_quote ADD CONSTRAINT supplier_quote_hold_status
    CHECK ("holdStatus" IN ('none', 'asked', 'extended', 'refused', 'max_validity'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS supplier_quote_status_valid_until_idx
  ON ops.supplier_quote ("status", "validUntil");

ALTER TABLE ops.enquiry_line
  ADD COLUMN IF NOT EXISTS "giveUpExtensions" int NOT NULL DEFAULT 0;

COMMIT;
