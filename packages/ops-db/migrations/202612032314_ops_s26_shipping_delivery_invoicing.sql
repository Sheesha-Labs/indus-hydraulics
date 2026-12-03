-- S26 (boards 44, 45, 46, 73): shipping documents, proof of delivery, tax invoices and order profit.
--   shipment                  podDocumentId, podSignedAt, podPhotoFileIds; delivered (any kind) needs the POD
--   shipping_doc_requirement  requestedAt, requestOutboundId, sourceClause (the client PO clause that asks for it),
--                             supplierPoId (a supplier document belongs to one PO); one row per (order, shipment, kind,
--                             issuer, PO)
--   client_invoice            vatTreatment (standard | zero_rated | mixed), fxRateDate, reminderPlan
--   triggers                  client_invoice_never_void_after_sent: a tax invoice past draft never becomes void;
--                             tax_invoice_never_cancelled (document) now also refuses void once a tax invoice left draft
-- Asserts the catalogue rows capture_pod and document_checklist_reminders exist (S03 seed).

BEGIN;

ALTER TABLE ops.shipment
  ADD COLUMN IF NOT EXISTS "podDocumentId" uuid,
  ADD COLUMN IF NOT EXISTS "podSignedAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS "podPhotoFileIds" uuid[] NOT NULL DEFAULT '{}';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shipment_delivered_needs_pod') THEN
    ALTER TABLE ops.shipment ADD CONSTRAINT shipment_delivered_needs_pod
      CHECK ("status" NOT IN ('delivered', 'delivered_with_remarks', 'partially_delivered') OR "podDocumentId" IS NOT NULL) NOT VALID;
  END IF;
END $$;

ALTER TABLE ops.shipping_doc_requirement
  ADD COLUMN IF NOT EXISTS "requestedAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS "requestOutboundId" uuid,
  ADD COLUMN IF NOT EXISTS "sourceClause" text,
  ADD COLUMN IF NOT EXISTS "supplierPoId" uuid REFERENCES ops.supplier_po("id");
CREATE UNIQUE INDEX IF NOT EXISTS shipping_doc_requirement_key ON ops.shipping_doc_requirement
  ("orderId", COALESCE("shipmentId", '00000000-0000-0000-0000-000000000000'::uuid), "documentKind", "issuer",
   COALESCE("supplierPoId", '00000000-0000-0000-0000-000000000000'::uuid));

ALTER TABLE ops.client_invoice
  ADD COLUMN IF NOT EXISTS "vatTreatment" text,
  ADD COLUMN IF NOT EXISTS "fxRateDate" date,
  ADD COLUMN IF NOT EXISTS "reminderPlan" jsonb NOT NULL
    DEFAULT '{"minus7":true,"due":true,"plus7":true,"plus14":true,"ccContactManager":false,"creditHoldAt30":true}';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'client_invoice_vat_treatment') THEN
    ALTER TABLE ops.client_invoice ADD CONSTRAINT client_invoice_vat_treatment
      CHECK ("vatTreatment" IS NULL OR "vatTreatment" IN ('standard', 'zero_rated', 'mixed'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION ops.client_invoice_never_void_after_sent() RETURNS trigger
LANGUAGE plpgsql SET search_path = ops, pg_catalog AS $$
BEGIN
  IF NEW."kind" = 'tax_invoice' AND NEW."status" = 'void' AND OLD."status" <> 'draft' THEN
    RAISE EXCEPTION 'a tax invoice that has left draft is never voided; issue a credit note instead'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS client_invoice_never_void_after_sent ON ops.client_invoice;
CREATE TRIGGER client_invoice_never_void_after_sent BEFORE UPDATE ON ops.client_invoice
  FOR EACH ROW EXECUTE FUNCTION ops.client_invoice_never_void_after_sent();

CREATE OR REPLACE FUNCTION ops.tax_invoice_never_cancelled() RETURNS trigger
LANGUAGE plpgsql SET search_path = ops, pg_catalog AS $$
BEGIN
  IF NEW."kind" = 'tax_invoice' AND NEW."status" = 'cancelled' THEN
    RAISE EXCEPTION 'a tax invoice is never cancelled; issue a credit note instead'
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."kind" = 'tax_invoice' AND NEW."status" = 'void' AND OLD."status" <> 'draft' THEN
    RAISE EXCEPTION 'a tax invoice that has left draft is never voided; issue a credit note instead'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['capture_pod', 'document_checklist_reminders'] LOOP
    IF NOT EXISTS (SELECT 1 FROM ops.autopilot_action_def WHERE key = k) THEN
      RAISE EXCEPTION 'S26 expects action % from the S03 catalogue seed', k;
    END IF;
  END LOOP;
END $$;

COMMIT;
