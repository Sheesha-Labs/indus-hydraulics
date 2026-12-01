-- Indus Operations · S15-T00 · supplier quote capture, mapping exceptions and the FX lock
--
--   fx_rate              the CBUAE row as printed: the quote unit (JPY per 100), the printed rate, the raw page's
--                        sha256 and URL, the sanity checks it passed, a stale flag (kept from yesterday when today's
--                        row failed), who entered a manual rate and why. Rates are never silently replaced: ops_app
--                        may insert, and may update only `stale`.
--   fx_fetch_attempt     one row per fetch slot (06, 08, 10 GST), manual entry or back-fill, with its outcome.
--   supplier_quote       the rate date it locked to, whether the Assistant confirmed it on its own, the capture prompt
--                        version, and the sha256 of the content it was read from (de-duplication).
--   supplier_quote_line  weight, volume and HS code; the price basis (per set of 2 …) and the printed quantity and
--                        line total; how the line was mapped and how sure that is; the source spans of its values;
--                        whether the make differs from the one asked.
--   quote_exception      the options drawn on the board 143 card and the one chosen.
--   quotation_line, quotation, line_selection
--                        "supplier revised": work built on a quote that a v2 has superseded (board 145).
--   sending_rule         supplier_query (ask_open_copy's currency and clearer-copy questions): purchase@, RFQ thread.
--
-- The new enum values (202612011727) are not used here. Idempotent throughout.

BEGIN;

-- fx_rate ─────────────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE ops.fx_rate
  ADD COLUMN IF NOT EXISTS "quoteUnit"   int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "printedRate" numeric(20, 10),
  ADD COLUMN IF NOT EXISTS "rawSha256"   char(64),
  ADD COLUMN IF NOT EXISTS "sourceUrl"   text,
  ADD COLUMN IF NOT EXISTS checks        jsonb,
  ADD COLUMN IF NOT EXISTS stale         boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "enteredById" uuid REFERENCES ops."user"(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS note          text;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fx_rate_quote_unit_check') THEN
    ALTER TABLE ops.fx_rate ADD CONSTRAINT fx_rate_quote_unit_check CHECK ("quoteUnit" IN (1, 100, 1000));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fx_rate_positive_check') THEN
    ALTER TABLE ops.fx_rate ADD CONSTRAINT fx_rate_positive_check CHECK ("rateToAed" > 0);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS fx_rate_currency_date_idx ON ops.fx_rate (currency, "rateDate" DESC);

-- Insert-only, except the stale flag.
REVOKE UPDATE, DELETE ON ops.fx_rate FROM ops_app;
GRANT SELECT, INSERT ON ops.fx_rate TO ops_app;
GRANT UPDATE (stale) ON ops.fx_rate TO ops_app;

-- fx_fetch_attempt ────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ops.fx_fetch_attempt (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "rateDate"   date,
  slot         text NOT NULL,
  status       text NOT NULL,
  "rowsStored" int NOT NULL DEFAULT 0,
  "rawSha256"  char(64),
  error        text,
  at           timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT fx_fetch_attempt_slot_check CHECK (slot IN ('06', '08', '10', 'manual', 'backfill')),
  CONSTRAINT fx_fetch_attempt_status_check
    CHECK (status IN ('stored', 'unchanged', 'failed', 'sanity_failed', 'skipped_holiday'))
);
CREATE INDEX IF NOT EXISTS fx_fetch_attempt_rate_date_idx ON ops.fx_fetch_attempt ("rateDate");
CREATE INDEX IF NOT EXISTS fx_fetch_attempt_at_idx ON ops.fx_fetch_attempt (at DESC);

ALTER TABLE ops.fx_fetch_attempt ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'fx_fetch_attempt'
                 AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.fx_fetch_attempt AS PERMISSIVE FOR ALL TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
REVOKE ALL ON ops.fx_fetch_attempt FROM ops_app;
GRANT SELECT, INSERT ON ops.fx_fetch_attempt TO ops_app;

-- supplier_quote ──────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE ops.supplier_quote
  ADD COLUMN IF NOT EXISTS "fxRateDate"     date,
  ADD COLUMN IF NOT EXISTS "autoConfirmed"  boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "captureVersion" text,
  ADD COLUMN IF NOT EXISTS "contentSha256"  char(64);
CREATE INDEX IF NOT EXISTS supplier_quote_content_sha_idx ON ops.supplier_quote ("contentSha256");
CREATE INDEX IF NOT EXISTS supplier_quote_supplier_rfq_idx ON ops.supplier_quote ("supplierId", "rfqId");

-- supplier_quote_line ─────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE ops.supplier_quote_line
  ADD COLUMN IF NOT EXISTS "weightKg"          numeric(12, 3),
  ADD COLUMN IF NOT EXISTS "volumeM3"          numeric(12, 4),
  ADD COLUMN IF NOT EXISTS "hsCode"            text,
  ADD COLUMN IF NOT EXISTS "priceBasis"        text,
  ADD COLUMN IF NOT EXISTS "basisQty"          numeric(18, 4),
  ADD COLUMN IF NOT EXISTS "printedQty"        text,
  ADD COLUMN IF NOT EXISTS "printedLineTotal"  text,
  ADD COLUMN IF NOT EXISTS "mappingMethod"     text,
  ADD COLUMN IF NOT EXISTS "mappingConfidence" ops."Confidence",
  ADD COLUMN IF NOT EXISTS "sourceSpanIds"     uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "isAlternativeMake" boolean NOT NULL DEFAULT false;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_quote_line_price_basis_check') THEN
    ALTER TABLE ops.supplier_quote_line ADD CONSTRAINT supplier_quote_line_price_basis_check
      CHECK ("priceBasis" IS NULL OR "priceBasis" IN ('piece', 'set', 'pair', 'metre', 'reel', 'kg', 'lot', 'unknown'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_quote_line_mapping_method_check') THEN
    ALTER TABLE ops.supplier_quote_line ADD CONSTRAINT supplier_quote_line_mapping_method_check
      CHECK ("mappingMethod" IS NULL OR "mappingMethod" IN ('internal_ref', 'part_no', 'description', 'model', 'manual'));
  END IF;
END $$;

-- quote_exception ─────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE ops.quote_exception
  ADD COLUMN IF NOT EXISTS options        jsonb,
  ADD COLUMN IF NOT EXISTS "chosenOption" text,
  ADD COLUMN IF NOT EXISTS "createdAt"    timestamptz(3) NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS quote_exception_line_idx ON ops.quote_exception ("quoteLineId");

-- "Supplier revised" (board 145) ──────────────────────────────────────────────────────────────────────────────
ALTER TABLE ops.quotation_line ADD COLUMN IF NOT EXISTS "sourceRevisedAt" timestamptz(3);
ALTER TABLE ops.quotation ADD COLUMN IF NOT EXISTS "supplierRevisedAt" timestamptz(3);
ALTER TABLE ops.line_selection ADD COLUMN IF NOT EXISTS "sourceSupersededAt" timestamptz(3);

-- Sending rule (board 87) for ask_open_copy's quote questions: from purchase@ in the supplier's RFQ thread.
INSERT INTO ops.sending_rule ("kind", "fromRole", "ccRole", "ccSpecial", "threadMode", "updatedAt") VALUES
  ('supplier_query', 'supplier', 'client', NULL, 'rfq_thread', now())
ON CONFLICT DO NOTHING;

COMMIT;
