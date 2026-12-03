-- S31-T04 (board 210, §4.6): link, move and merge. One row per operation: what it previewed, the before-state of
-- every row it changed (keyed by table and id) and the rows it created, so Undo restores exactly within the
-- window. Snapshots older than 30 days are stripped by ops.record_operation.expire (ids kept).

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE n.nspname = 'ops' AND t.typname = 'RecordOperationKind') THEN
    CREATE TYPE ops."RecordOperationKind" AS ENUM ('move_message', 'move_document', 'move_line', 'merge_enquiries', 'split_enquiry');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE n.nspname = 'ops' AND t.typname = 'RecordOperationStatus') THEN
    CREATE TYPE ops."RecordOperationStatus" AS ENUM ('applied', 'undone', 'expired', 'reversed');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS ops.record_operation (
  "id"           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "kind"         ops."RecordOperationKind" NOT NULL,
  "status"       ops."RecordOperationStatus" NOT NULL DEFAULT 'applied',
  "actorId"      UUID NOT NULL REFERENCES ops."user"(id),
  "actionId"     UUID REFERENCES ops.assistant_action(id),
  "sourceIds"    UUID[] NOT NULL,
  "targetIds"    UUID[] NOT NULL,
  "preview"      JSONB NOT NULL,
  "snapshot"     JSONB NOT NULL,
  "createdIds"   JSONB,
  "appliedAt"    TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "undoUntil"    TIMESTAMPTZ(3) NOT NULL,
  "undoneAt"     TIMESTAMPTZ(3),
  "reversedById" UUID REFERENCES ops.record_operation(id)
);
CREATE INDEX IF NOT EXISTS record_operation_actor_idx ON ops.record_operation ("actorId", "appliedAt" DESC);
CREATE INDEX IF NOT EXISTS record_operation_source_gin ON ops.record_operation USING gin ("sourceIds");
CREATE INDEX IF NOT EXISTS record_operation_target_gin ON ops.record_operation USING gin ("targetIds");
CREATE INDEX IF NOT EXISTS record_operation_open_idx ON ops.record_operation ("undoUntil") WHERE "status" = 'applied';
ALTER TABLE ops.record_operation ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'record_operation' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.record_operation TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.record_operation TO ops_app;

ALTER TABLE ops.enquiry ADD COLUMN IF NOT EXISTS "mergedIntoId" UUID REFERENCES ops.enquiry(id);

COMMIT;
