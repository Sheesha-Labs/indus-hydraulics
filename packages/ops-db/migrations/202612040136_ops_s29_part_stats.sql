-- S29 (boards 162-164): the parts memory.
--   part."mergedIntoId"        a spelling-variant part merged into another (165) drops out of the index
--   ops.part_stat              one row per part, refreshed by ops.parts.stats.refresh, so the index is one indexed read
--   ops.part_price_history_v   every priced observation of a part: confirmed supplier quote lines (FX locked at
--                              capture) and quotation lines that left (FX of the quotation), with the AED value then

BEGIN;

ALTER TABLE ops.part ADD COLUMN IF NOT EXISTS "mergedIntoId" UUID REFERENCES ops.part(id);
CREATE INDEX IF NOT EXISTS part_merged_into_idx ON ops.part ("mergedIntoId") WHERE "mergedIntoId" IS NOT NULL;

CREATE TABLE IF NOT EXISTS ops.part_stat (
  "partId"                UUID PRIMARY KEY REFERENCES ops.part(id) ON DELETE CASCADE,
  "asked12m"              INTEGER NOT NULL DEFAULT 0,
  "clients12m"            INTEGER NOT NULL DEFAULT 0,
  "asked6m"               INTEGER NOT NULL DEFAULT 0,
  "clients6m"             INTEGER NOT NULL DEFAULT 0,
  "suppliersQuoted"       INTEGER NOT NULL DEFAULT 0,
  "lastSupplierPrice"     NUMERIC(18, 4),
  "lastSupplierCurrency"  CHAR(3),
  "lastSupplierPriceAed"  NUMERIC(18, 4),
  "lastSupplierAt"        DATE,
  "lastSupplierCompanyId" UUID,
  "lastIndusPrice"        NUMERIC(18, 4),
  "lastIndusCurrency"     CHAR(3),
  "lastIndusAt"           DATE,
  "quotationsCount"       INTEGER NOT NULL DEFAULT 0,
  "wonCount"              INTEGER NOT NULL DEFAULT 0,
  "winRateByValuePct"     NUMERIC(9, 4),
  "priceTrendPct"         NUMERIC(9, 4),
  "onWebsite"             BOOLEAN NOT NULL DEFAULT false,
  "websiteUrl"            TEXT,
  "refreshedAt"           TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS part_stat_asked_idx ON ops.part_stat ("asked12m" DESC);
CREATE INDEX IF NOT EXISTS part_stat_gap_idx ON ops.part_stat ("asked12m" DESC)
  WHERE "onWebsite" = false AND "asked12m" >= 5;
CREATE INDEX IF NOT EXISTS part_stat_never_won_idx ON ops.part_stat ("quotationsCount" DESC)
  WHERE "wonCount" = 0 AND "quotationsCount" >= 3;
CREATE INDEX IF NOT EXISTS part_stat_trend_idx ON ops.part_stat ("priceTrendPct" DESC NULLS LAST);

ALTER TABLE ops.part_stat ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'part_stat' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.part_stat TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON ops.part_stat TO ops_app;

CREATE OR REPLACE VIEW ops.part_price_history_v AS
  SELECT 'supplier_quote'::text                                   AS "source",
         l."id"                                                   AS "lineId",
         l."partId",
         coalesce(q."quoteDate", q."receivedAt"::date)            AS "observedOn",
         q."supplierId"                                           AS "companyId",
         l."unitPrice",
         q."currency",
         q."fxRateToAed"                                          AS "fxAedPerUnit",
         q."fxRateDate",
         round(l."unitPrice" * q."fxRateToAed", 4)                AS "unitPriceAed",
         q."supplierRef"                                          AS "ref",
         q."enquiryId",
         l."leadTimeText"                                         AS "leadText",
         NULL::numeric(9, 4)                                      AS "marginPct",
         NULL::text                                               AS "outcome"
    FROM ops.supplier_quote_line l
    JOIN ops.supplier_quote q ON q."id" = l."quoteId"
   WHERE l."partId" IS NOT NULL AND l."unitPrice" IS NOT NULL AND q."status" = 'confirmed'
  UNION ALL
  SELECT 'quotation'::text,
         ql."id",
         el."partId",
         qn."sentAt"::date,
         qn."clientId",
         ql."rate",
         qn."currency",
         qn."fxRateToAed",
         (qn."fxSnapshot" ->> 'rateDate')::date,
         round(ql."rate" * qn."fxRateToAed", 4),
         qn."number",
         qn."enquiryId",
         ql."leadText",
         ql."marginPct",
         CASE WHEN qn."status" IN ('won', 'lost') THEN qn."status"::text END
    FROM ops.quotation_line ql
    JOIN ops.quotation qn ON qn."id" = ql."quotationId"
    JOIN ops.enquiry_line el ON el."id" = ql."enquiryLineId"
   WHERE el."partId" IS NOT NULL AND ql."rate" IS NOT NULL
     AND qn."status" IN ('sent', 'viewed', 'evaluating', 'won', 'lost', 'superseded');

ALTER VIEW ops.part_price_history_v OWNER TO postgres;
GRANT SELECT ON ops.part_price_history_v TO ops_app;

COMMIT;
