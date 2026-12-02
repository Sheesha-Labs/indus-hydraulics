-- Indus Operations · S16 · landed cost, Compare and recommend (C38, ADR-18, boards 148–153, 169)
--
-- landed_cost            inputs next to the result (board 149 rule): qty, volume per unit, MOQ waste, the FX row and
--                        date it used, the quotation currency and the landed unit in it, warnings, and inputsHash (the
--                        sha256 of the canonical inputs: an unchanged recompute inserts nothing).
-- landed_cost_component  when an override was made, and the lesson that changed an assumption (board 152).
-- enquiry                requiredBy: the date the goods must arrive, which lead times are compared with (board 148).
-- enquiry_line           the line's HS code (duty data, board 149 "Set HS code"), and "Accept (market moved)" (board
--                        151): who, when and why, so the S17 price guard does not flag the jump again.
-- supplier_quote         "Ask for better price" (S16-T06): when it was asked and what came of it (revised / no change).
--
-- No enum value: the price ask is OutboundKind supplier_query with S15's sending rule (purchase@, RFQ thread, Cc
-- sales@). The partial unique indexes "one current landed row per quote line" and "one current selection per line"
-- already exist (202611220000). The setting and the template are in 202612012012_ops_s16_settings_templates_seed.
-- Idempotent.

BEGIN;

ALTER TABLE ops.landed_cost
  ADD COLUMN IF NOT EXISTS qty                 numeric(18, 4),
  ADD COLUMN IF NOT EXISTS "volumeCbmPerUnit"  numeric(18, 6),
  ADD COLUMN IF NOT EXISTS "moqWasteAed"       numeric(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "fxRateId"          uuid REFERENCES ops.fx_rate(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "fxRateDate"        date,
  ADD COLUMN IF NOT EXISTS "quotationCurrency" char(3),
  ADD COLUMN IF NOT EXISTS "landedUnitQuote"   numeric(18, 4),
  ADD COLUMN IF NOT EXISTS "freightMode"       ops."FreightMode",
  ADD COLUMN IF NOT EXISTS warnings            text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "inputsHash"        char(64) NOT NULL DEFAULT '';

ALTER TABLE ops.landed_cost_component
  ADD COLUMN IF NOT EXISTS "overriddenAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS "lessonId"     uuid REFERENCES ops.lesson(id) ON DELETE SET NULL;

-- The date the goods must arrive (board 148 "8 wk meets 30 Nov"); `deadline` is the client's closing date.
ALTER TABLE ops.enquiry ADD COLUMN IF NOT EXISTS "requiredBy" date;

ALTER TABLE ops.enquiry_line
  ADD COLUMN IF NOT EXISTS "hsCode"               text,
  ADD COLUMN IF NOT EXISTS "marketAcceptedAt"     timestamptz(3),
  ADD COLUMN IF NOT EXISTS "marketAcceptedById"   uuid REFERENCES ops."user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "marketAcceptedReason" text;

ALTER TABLE ops.supplier_quote
  ADD COLUMN IF NOT EXISTS "priceAskedAt"    timestamptz(3),
  ADD COLUMN IF NOT EXISTS "priceAskOutcome" text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_quote_price_ask_outcome_check') THEN
    ALTER TABLE ops.supplier_quote ADD CONSTRAINT supplier_quote_price_ask_outcome_check
      CHECK ("priceAskOutcome" IS NULL OR "priceAskOutcome" IN ('pending', 'revised', 'no_change'));
  END IF;
END $$;

-- Compare reads current landed rows per enquiry line.
CREATE INDEX IF NOT EXISTS landed_cost_line_current_idx
  ON ops.landed_cost ("enquiryLineId") WHERE "isCurrent";

COMMIT;
