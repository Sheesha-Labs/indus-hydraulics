-- S27 (board 205): the Zoho push outbox and what Ops records about objects changed in Zoho.
--   zoho_push_item          one row per (object, local record, version): status queued -> waiting_undo -> pushing ->
--                           done | error | paused | skipped, attempts, errorKind, nextAttemptAt, zohoId
--   zoho_object_map         changedInZohoAt and zohoDiff (an edit made in Zoho is flagged, never overwritten)
--   integration_connection  pausedAt / pausedById (the Owner pauses sync)
-- RLS on zoho_push_item with the ops_app policy; ops_app SELECT, INSERT, UPDATE.

BEGIN;

CREATE TABLE IF NOT EXISTS ops.zoho_push_item (
  "id"             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "object"         ops."ZohoObject" NOT NULL,
  "localType"      ops."RecordType" NOT NULL,
  "localId"        uuid NOT NULL,
  "version"        int NOT NULL DEFAULT 1,
  "idempotencyKey" text NOT NULL UNIQUE,
  "status"         text NOT NULL DEFAULT 'queued'
                   CHECK ("status" IN ('queued', 'waiting_undo', 'pushing', 'done', 'error', 'paused', 'skipped')),
  "attempts"       int NOT NULL DEFAULT 0,
  "errorKind"      text CHECK ("errorKind" IS NULL OR "errorKind" IN ('mapping', 'auth', 'rate_limit', 'validation', 'unknown')),
  "lastError"      text,
  "nextAttemptAt"  timestamptz(3),
  "zohoId"         text,
  "createdAt"      timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt"      timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS zoho_push_item_due_idx ON ops.zoho_push_item ("status", "nextAttemptAt");
CREATE INDEX IF NOT EXISTS zoho_push_item_local_idx ON ops.zoho_push_item ("localType", "localId");
ALTER TABLE ops.zoho_push_item ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'zoho_push_item' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.zoho_push_item TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.zoho_push_item TO ops_app;

ALTER TABLE ops.zoho_object_map
  ADD COLUMN IF NOT EXISTS "changedInZohoAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS "zohoDiff" jsonb;

ALTER TABLE ops.integration_connection
  ADD COLUMN IF NOT EXISTS "pausedAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS "pausedById" uuid;

COMMIT;
