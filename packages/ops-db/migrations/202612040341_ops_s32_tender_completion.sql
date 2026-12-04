-- S32 (boards 172–177): what the tender tables still need.
--   tender               buyer company and zone, portal registration, optimistic version, plan basis, missed, outcome
--   tender_plan_step     late counts, slack, a note
--   tender_requirement   the verbatim source (span + quote), confidence, evidence kind, the person's decision
--   tender_query         channel, identifier check, effect, the email that carried it, addendum link, version
--   approved_make        source page/span, last tender, aliases
--   approved_make_check  tender, supplier, commodity and the decision (offer approved make / deviate / exclude)
--   bid_pack_item        requirement link, files, stale, required, note
--   bid_pack_build       one row per built pack (PDF, ZIP, XLSX), with what was missing

BEGIN;

ALTER TABLE ops.tender
  ADD COLUMN IF NOT EXISTS "buyerCompanyId" UUID REFERENCES ops.company(id),
  ADD COLUMN IF NOT EXISTS "buyerTimezone" TEXT NOT NULL DEFAULT 'Asia/Dubai',
  ADD COLUMN IF NOT EXISTS "portalRegistrationRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "planComputedAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "planBasisHash" TEXT,
  ADD COLUMN IF NOT EXISTS "missedAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "outcomeNote" TEXT;
CREATE INDEX IF NOT EXISTS "tender_buyerCompanyId_idx" ON ops.tender ("buyerCompanyId");
CREATE INDEX IF NOT EXISTS tender_status_closing_idx ON ops.tender (status, "closingAt");

ALTER TABLE ops.tender_plan_step
  ADD COLUMN IF NOT EXISTS "lateCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lateWorkingDays" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "slackWorkingDays" NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS "note" TEXT;

ALTER TABLE ops.tender_requirement
  ADD COLUMN IF NOT EXISTS "sourceSpanId" UUID REFERENCES ops.source_span(id),
  ADD COLUMN IF NOT EXISTS "sourceQuote" TEXT,
  ADD COLUMN IF NOT EXISTS "confidence" ops."Confidence",
  ADD COLUMN IF NOT EXISTS "evidenceKind" TEXT,
  ADD COLUMN IF NOT EXISTS "note" TEXT,
  ADD COLUMN IF NOT EXISTS "decidedById" UUID,
  ADD COLUMN IF NOT EXISTS "decidedAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "extractedByActionId" UUID;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tender_requirement_evidence_kind') THEN
    ALTER TABLE ops.tender_requirement ADD CONSTRAINT tender_requirement_evidence_kind CHECK (
      "evidenceKind" IS NULL OR "evidenceKind" IN ('company_document','supplier_certificates','signed_by_owner','approved_makes','bid_pack','none'));
  END IF;
END $$;

ALTER TABLE ops.tender_query
  ADD COLUMN IF NOT EXISTS "channel" TEXT NOT NULL DEFAULT 'portal',
  ADD COLUMN IF NOT EXISTS "identifierCheck" JSONB,
  ADD COLUMN IF NOT EXISTS "effectNote" TEXT,
  ADD COLUMN IF NOT EXISTS "outboundEmailId" UUID REFERENCES ops.outbound_email(id),
  ADD COLUMN IF NOT EXISTS "addendumId" UUID REFERENCES ops.tender_addendum(id),
  ADD COLUMN IF NOT EXISTS "copiedAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 0;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tender_query_channel') THEN
    ALTER TABLE ops.tender_query ADD CONSTRAINT tender_query_channel CHECK ("channel" IN ('portal','email','hand'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tender_query_ref_format') THEN
    ALTER TABLE ops.tender_query ADD CONSTRAINT tender_query_ref_format CHECK (ref ~ '^TQ-[0-9]{2,}$') NOT VALID;
  END IF;
END $$;

ALTER TABLE ops.approved_make
  ADD COLUMN IF NOT EXISTS "sourcePage" INTEGER,
  ADD COLUMN IF NOT EXISTS "sourceSpanId" UUID REFERENCES ops.source_span(id),
  ADD COLUMN IF NOT EXISTS "lastTenderRef" TEXT,
  ADD COLUMN IF NOT EXISTS "aliases" TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE ops.approved_make_check
  ADD COLUMN IF NOT EXISTS "tenderId" UUID REFERENCES ops.tender(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS "supplierId" UUID REFERENCES ops.company(id),
  ADD COLUMN IF NOT EXISTS "commodity" TEXT,
  ADD COLUMN IF NOT EXISTS "decision" TEXT,
  ADD COLUMN IF NOT EXISTS "justification" TEXT,
  ADD COLUMN IF NOT EXISTS "deviationId" UUID REFERENCES ops.deviation(id),
  ADD COLUMN IF NOT EXISTS "rfqChangeId" UUID,
  ADD COLUMN IF NOT EXISTS "decidedAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "coveredByCheckId" UUID REFERENCES ops.approved_make_check(id);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'approved_make_check_decision') THEN
    ALTER TABLE ops.approved_make_check ADD CONSTRAINT approved_make_check_decision CHECK (
      "decision" IS NULL OR "decision" IN ('offer_approved_make','deviate','exclude'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'approved_make_check_justified') THEN
    ALTER TABLE ops.approved_make_check ADD CONSTRAINT approved_make_check_justified CHECK (
      "decision" IS DISTINCT FROM 'deviate' OR length(coalesce("justification", '')) >= 10);
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS approved_make_check_tender_line ON ops.approved_make_check ("tenderId", "supplierQuoteLineId")
  WHERE "supplierQuoteLineId" IS NOT NULL;

ALTER TABLE ops.bid_pack_item
  ADD COLUMN IF NOT EXISTS "requirementId" UUID REFERENCES ops.tender_requirement(id),
  ADD COLUMN IF NOT EXISTS "fileIds" UUID[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "stale" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "required" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "note" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS bid_pack_item_tender_kind_label ON ops.bid_pack_item ("tenderId", kind, label);

CREATE TABLE IF NOT EXISTS ops.bid_pack_build (
  "id"              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenderId"        UUID NOT NULL REFERENCES ops.tender(id) ON DELETE CASCADE,
  "version"         INTEGER NOT NULL,
  "status"          TEXT NOT NULL DEFAULT 'queued' CHECK ("status" IN ('queued','running','done','failed')),
  "pdfFileId"       UUID,
  "zipFileId"       UUID,
  "xlsxFileId"      UUID,
  "missingItems"    JSONB NOT NULL DEFAULT '[]',
  "identifierCheck" JSONB,
  "error"           TEXT,
  "requestedById"   UUID,
  "startedAt"       TIMESTAMPTZ(3),
  "finishedAt"      TIMESTAMPTZ(3),
  "createdAt"       TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  UNIQUE ("tenderId", "version")
);
ALTER TABLE ops.bid_pack_build ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'bid_pack_build' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.bid_pack_build TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.bid_pack_build TO ops_app;

COMMIT;
