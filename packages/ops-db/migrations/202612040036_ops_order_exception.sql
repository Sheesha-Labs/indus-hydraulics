-- S28 (boards 195-201): order exceptions and supplier PO adjustments.
--   enums           OrderExceptionKind, OrderExceptionStatus, SupplierPoAdjustmentKind, SupplierPoAdjustmentStatus
--   order_exception one row per exception on an order (collection, inspection failure, supplier issue, client
--                   change, claim, supplier documents, reissue); one open exception per (order, kind, subject)
--   supplier_po_adjustment  deductions, surcharges, refund requests and cancellation credits on a supplier PO
--   claim.number    CL-<ref>-NN, unique
--   order_line.promisedDeliveryDate  the revised date told to the client (null = order.requiredDeliveryDate)
-- RLS with the ops_app policy on both tables; ops_app SELECT, INSERT, UPDATE.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'ops' AND t.typname = 'OrderExceptionKind') THEN
    CREATE TYPE ops."OrderExceptionKind" AS ENUM ('collection', 'inspection_failure', 'supplier_issue', 'client_change', 'claim', 'supplier_documents', 'reissue');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'ops' AND t.typname = 'OrderExceptionStatus') THEN
    CREATE TYPE ops."OrderExceptionStatus" AS ENUM ('open', 'decided', 'resolved', 'cancelled');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'ops' AND t.typname = 'SupplierPoAdjustmentKind') THEN
    CREATE TYPE ops."SupplierPoAdjustmentKind" AS ENUM ('deduction', 'surcharge', 'refund_request', 'cancellation_credit');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'ops' AND t.typname = 'SupplierPoAdjustmentStatus') THEN
    CREATE TYPE ops."SupplierPoAdjustmentStatus" AS ENUM ('proposed', 'agreed', 'applied', 'cancelled');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS ops.order_exception (
  "id"              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "orderId"         uuid NOT NULL REFERENCES ops."order"("id") ON DELETE CASCADE,
  "enquiryId"       uuid NOT NULL REFERENCES ops.enquiry("id"),
  "kind"            ops."OrderExceptionKind" NOT NULL,
  "status"          ops."OrderExceptionStatus" NOT NULL DEFAULT 'open',
  "title"           text NOT NULL,
  "trigger"         text NOT NULL CHECK ("trigger" IN ('manual', 'mail', 'inspection', 'slip', 'pod_remarks', 'invoice_mismatch', 'document_menu')),
  "subjectType"     ops."RecordType",
  "subjectId"       uuid,
  "sourceMessageId" uuid,
  "decision"        jsonb,
  "effects"         jsonb,
  "openedByKind"    ops."ActorKind" NOT NULL,
  "openedById"      uuid,
  "decidedById"     uuid REFERENCES ops."user"("id"),
  "decidedAt"       timestamptz(3),
  "resolvedAt"      timestamptz(3),
  "createdAt"       timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt"       timestamptz(3) NOT NULL DEFAULT now(),
  "version"         int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS order_exception_order_status_idx ON ops.order_exception ("orderId", "status");
CREATE INDEX IF NOT EXISTS order_exception_subject_idx ON ops.order_exception ("subjectType", "subjectId");
CREATE UNIQUE INDEX IF NOT EXISTS order_exception_open_key ON ops.order_exception
  ("orderId", "kind", COALESCE("subjectId", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "status" IN ('open', 'decided');

CREATE TABLE IF NOT EXISTS ops.supplier_po_adjustment (
  "id"               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "supplierPoId"     uuid NOT NULL REFERENCES ops.supplier_po("id") ON DELETE CASCADE,
  "kind"             ops."SupplierPoAdjustmentKind" NOT NULL,
  "status"           ops."SupplierPoAdjustmentStatus" NOT NULL DEFAULT 'proposed',
  "amount"           numeric(18,4) NOT NULL CHECK ("amount" >= 0),
  "currency"         char(3) NOT NULL REFERENCES ops.currency("code"),
  "reason"           text NOT NULL,
  "orderExceptionId" uuid REFERENCES ops.order_exception("id"),
  "agreedAt"         timestamptz(3),
  "appliedAt"        timestamptz(3),
  "createdById"      uuid,
  "createdAt"        timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS supplier_po_adjustment_po_idx ON ops.supplier_po_adjustment ("supplierPoId");

ALTER TABLE ops.claim ADD COLUMN IF NOT EXISTS "number" text;
CREATE UNIQUE INDEX IF NOT EXISTS claim_number_key ON ops.claim ("number");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'claim_number_format') THEN
    ALTER TABLE ops.claim ADD CONSTRAINT claim_number_format CHECK ("number" IS NULL OR "number" ~ '^CL-[0-9A-Za-z]+-[0-9]{2,}$');
  END IF;
END $$;

ALTER TABLE ops.order_line ADD COLUMN IF NOT EXISTS "promisedDeliveryDate" date;

ALTER TABLE ops.order_exception ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.supplier_po_adjustment ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'order_exception' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.order_exception TO ops_app USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'supplier_po_adjustment' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.supplier_po_adjustment TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.order_exception, ops.supplier_po_adjustment TO ops_app;

COMMIT;
