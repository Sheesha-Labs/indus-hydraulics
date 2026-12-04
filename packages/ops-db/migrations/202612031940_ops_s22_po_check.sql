-- S22-T03/T04 (board 69; 01-map-screens-r1 board 69): a client PO is checked against the quotation BEFORE the order
-- exists, so the check gets its own row and po_check_item.orderId becomes optional.
--
--   ops.po_check        one per PO received: the enquiry and quotation it matched, the PO document and message,
--                       the PO number and date, status open → ready → order_created (or abandoned), what the capture
--                       read (extracted, with spans), the margins as quoted / as ordered / worst case, the cash
--                       effect of a payment-term change, the order it created; version for edits.
--   po_check_item       poCheckId (the check it belongs to), orderId nullable, reviewActionId (an owner decision
--                       sent to Review), createdAt.
-- RLS on with the ops_app policy; ops_app SELECT, INSERT, UPDATE.

BEGIN;

CREATE TABLE IF NOT EXISTS ops.po_check (
  "id"                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "enquiryId"           uuid NOT NULL REFERENCES ops.enquiry("id") ON DELETE CASCADE,
  "quotationId"         uuid REFERENCES ops.quotation("id"),
  "clientPoDocumentId"  uuid REFERENCES ops.document("id"),
  "mailMessageId"       uuid REFERENCES ops.mail_message("id"),
  "clientPoNumber"      text,
  "clientPoDate"        date,
  "status"              text NOT NULL DEFAULT 'open' CHECK ("status" IN ('open', 'ready', 'order_created', 'abandoned')),
  "flags"               text[] NOT NULL DEFAULT '{}',
  "extracted"           jsonb NOT NULL DEFAULT '{}'::jsonb,
  "marginAsQuotedPct"   numeric(9, 4),
  "marginAsOrderedPct"  numeric(9, 4),
  "marginWorstPct"      numeric(9, 4),
  "cashEffect"          jsonb,
  "orderId"             uuid REFERENCES ops."order"("id"),
  "actionId"            uuid,
  "version"             integer NOT NULL DEFAULT 0,
  "createdAt"           timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt"           timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS po_check_enquiry_idx ON ops.po_check ("enquiryId", "createdAt" DESC);
CREATE UNIQUE INDEX IF NOT EXISTS po_check_message_key ON ops.po_check ("mailMessageId") WHERE "mailMessageId" IS NOT NULL;

ALTER TABLE ops.po_check_item ADD COLUMN IF NOT EXISTS "poCheckId" uuid REFERENCES ops.po_check("id") ON DELETE CASCADE;
ALTER TABLE ops.po_check_item ALTER COLUMN "orderId" DROP NOT NULL;
ALTER TABLE ops.po_check_item ADD COLUMN IF NOT EXISTS "reviewActionId" uuid;
ALTER TABLE ops.po_check_item ADD COLUMN IF NOT EXISTS "createdAt" timestamptz(3) NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS po_check_item_check_idx ON ops.po_check_item ("poCheckId");

ALTER TABLE ops.po_check ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'po_check' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.po_check TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.po_check TO ops_app;

COMMIT;
