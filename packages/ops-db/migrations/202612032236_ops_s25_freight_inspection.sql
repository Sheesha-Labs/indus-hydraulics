-- S25 (boards 41, 42, 43, 72): forwarders, freight requests and quotes, the freight-booking pause, split shipments,
-- and the Owner-only release of an inspection with an exception.
--
--   company.isForwarder        + partial index
--   ops.freight_request        one request per (order, forwarder, shipment): the email, its thread, reply-by and
--                              status draft → sent → quoted | declined | no_reply | cancelled
--   freight_quote              requestId, the FX of the day, components added to make it comparable, the USD figure,
--                              booking
--   order                      freightBookingPausedAt / Reason (an inspection on hold pauses the booking)
--   shipment                   mergeBackUntil, the client's consent email and when it was recorded
--   inspection trigger         released_with_exception needs decidedById = the active Owner
-- RLS on freight_request with the ops_app policy; ops_app SELECT, INSERT, UPDATE.

BEGIN;

ALTER TABLE ops.company ADD COLUMN IF NOT EXISTS "isForwarder" boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS company_is_forwarder_idx ON ops.company ("isForwarder") WHERE "isForwarder";

CREATE TABLE IF NOT EXISTS ops.freight_request (
  "id"          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "orderId"     uuid NOT NULL REFERENCES ops."order"("id") ON DELETE CASCADE,
  "shipmentId"  uuid REFERENCES ops.shipment("id"),
  "forwarderId" uuid NOT NULL REFERENCES ops.company("id"),
  "contactId"   uuid REFERENCES ops.contact("id"),
  "outboundId"  uuid,
  "threadId"    uuid,
  "replyBy"     date,
  "status"      text NOT NULL DEFAULT 'draft'
                CHECK ("status" IN ('draft', 'sent', 'quoted', 'declined', 'no_reply', 'cancelled')),
  "createdAt"   timestamptz(3) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS freight_request_key
  ON ops.freight_request ("orderId", "forwarderId", COALESCE("shipmentId", '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS freight_request_order_idx ON ops.freight_request ("orderId");
ALTER TABLE ops.freight_request ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'freight_request' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.freight_request TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.freight_request TO ops_app;

ALTER TABLE ops.freight_quote
  ADD COLUMN IF NOT EXISTS "requestId" uuid REFERENCES ops.freight_request("id"),
  ADD COLUMN IF NOT EXISTS "fxRateDate" date,
  ADD COLUMN IF NOT EXISTS "fxAedPerUnit" numeric(20, 10),
  ADD COLUMN IF NOT EXISTS "addedComponents" jsonb,
  ADD COLUMN IF NOT EXISTS "comparableUsd" numeric(18, 4),
  ADD COLUMN IF NOT EXISTS "bookedAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS "bookingOutboundId" uuid;

ALTER TABLE ops."order"
  ADD COLUMN IF NOT EXISTS "freightBookingPausedAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS "freightBookingPausedReason" text;

ALTER TABLE ops.shipment
  ADD COLUMN IF NOT EXISTS "mergeBackUntil" date,
  ADD COLUMN IF NOT EXISTS "consentOutboundId" uuid,
  ADD COLUMN IF NOT EXISTS "consentRecordedAt" timestamptz(3);

CREATE OR REPLACE FUNCTION ops.inspection_exception_owner_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = ops, pg_catalog AS $$
BEGIN
  IF NEW."status" = 'released_with_exception' AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF NEW."decidedById" IS NULL OR NOT EXISTS (
      SELECT 1 FROM ops."user" u WHERE u."id" = NEW."decidedById" AND u."role" = 'owner' AND u."status" = 'active'
    ) THEN
      RAISE EXCEPTION 'only the active owner can release an inspection with an exception' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS inspection_exception_owner_only ON ops.inspection;
CREATE TRIGGER inspection_exception_owner_only BEFORE UPDATE ON ops.inspection
  FOR EACH ROW EXECUTE FUNCTION ops.inspection_exception_owner_only();

-- The five S25 actions come from the S03 catalogue seed (no rename needed); assert them.
DO $$
DECLARE k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['production_chasing', 'check_certificates', 'request_freight_quotes', 'capture_freight_quote', 'propose_split_shipment'] LOOP
    IF NOT EXISTS (SELECT 1 FROM ops.autopilot_action_def WHERE key = k) THEN
      RAISE EXCEPTION 'S25 expects action % from the S03 catalogue seed', k;
    END IF;
  END LOOP;
END $$;

COMMIT;
