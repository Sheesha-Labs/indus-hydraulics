-- Indus Operations · S12-T00 · RFQ options, per-recipient reply-by and the shortlist link
--
--   supplier_rfq            round (1 = first ask; a target price is never shown on round 1), the four "On this RFQ"
--                           toggles of board 63 (validity asked, target price, alternative make, cleaned datasheet),
--                           the issued RFQ document, and a release stamp for a ref given back with nothing sent.
--   supplier_rfq_recipient  reply-by per supplier (CN/JP get a day more), why that currency was asked, the language
--                           (English, or English with a Chinese line), the opener's provenance (generic or fetched),
--                           the supplier-local send label ("Mon 09:00 Osaka") and removal from a draft.
--   trade_group             reply-by of the group and the shortlist proposal that filled it.
--
-- ADD COLUMN IF NOT EXISTS throughout; no rows written.

BEGIN;

ALTER TABLE ops.supplier_rfq
  ADD COLUMN IF NOT EXISTS round                    int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "askValidityDays"        int NOT NULL DEFAULT 45,
  ADD COLUMN IF NOT EXISTS "showTargetPrice"        boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "askAlternativeMake"     boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "attachCleanedDatasheet" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "rfqDocumentId"          uuid REFERENCES ops.document(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "releasedAt"             timestamptz(3),
  ADD COLUMN IF NOT EXISTS "releasedReason"         text;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_rfq_round_check') THEN
    ALTER TABLE ops.supplier_rfq ADD CONSTRAINT supplier_rfq_round_check CHECK (round >= 1);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_rfq_validity_check') THEN
    ALTER TABLE ops.supplier_rfq
      ADD CONSTRAINT supplier_rfq_validity_check CHECK ("askValidityDays" BETWEEN 1 AND 365);
  END IF;
  -- A target price is never shown on the first round (board 63).
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_rfq_target_price_round_check') THEN
    ALTER TABLE ops.supplier_rfq
      ADD CONSTRAINT supplier_rfq_target_price_round_check CHECK (NOT "showTargetPrice" OR round > 1);
  END IF;
  -- A release always says why.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_rfq_released_reason_check') THEN
    ALTER TABLE ops.supplier_rfq
      ADD CONSTRAINT supplier_rfq_released_reason_check CHECK (("releasedAt" IS NULL) = ("releasedReason" IS NULL));
  END IF;
END $$;

ALTER TABLE ops.supplier_rfq_recipient
  ADD COLUMN IF NOT EXISTS "replyBy"             date,
  ADD COLUMN IF NOT EXISTS "currencyAskedReason" text,
  ADD COLUMN IF NOT EXISTS language              ops."RfqLanguage" NOT NULL DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS "openerGeneric"       boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "openerFetchedAt"     timestamptz(3),
  ADD COLUMN IF NOT EXISTS "localSendLabel"      text,
  ADD COLUMN IF NOT EXISTS "removedAt"           timestamptz(3);

ALTER TABLE ops.trade_group
  ADD COLUMN IF NOT EXISTS "replyBy"           date,
  ADD COLUMN IF NOT EXISTS "shortlistActionId" uuid;

CREATE INDEX IF NOT EXISTS supplier_rfq_recipient_rfq_status_idx
  ON ops.supplier_rfq_recipient ("rfqId", status);

COMMIT;
