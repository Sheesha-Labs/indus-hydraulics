-- S37-T04 · backups (ADR-32): one row per backup or drill, and the weekly storage copy's ledger.
--
--   ops.backup_run     storage_weekly (ops.backup.storage), db_monthly (scripts/ops-backup/monthly-dump.sh),
--                      restore_drill (scripts/ops-backup/restore-drill.sh). `location` is a non-secret label; `detail`
--                      holds row counts for a dump and the checks of a drill. Settings › Data and privacy reads the
--                      latest row of each kind.
--   ops.backup_object  one row per (bucket, path, etag) copied to ops-backup (at `<bucket>/<path>`; Ops never
--                      overwrites an object, so a path keeps one ETag). `seenAt` is bumped by every listing that
--                      finds the object; a row not seen by a complete run gets sourceMissingSince, and is pruned from
--                      ops-backup after backup.policy.deletedObjectRetentionDays.

BEGIN;

CREATE TABLE IF NOT EXISTS ops.backup_run (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind          text NOT NULL CHECK (kind IN ('storage_weekly', 'db_monthly', 'restore_drill')),
  status        text NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
  "startedAt"   timestamptz(3) NOT NULL,
  "finishedAt"  timestamptz(3),
  objects       int,
  bytes         bigint,
  sha256        text,
  location      text,
  detail        jsonb NOT NULL DEFAULT '{}',
  "runById"     uuid REFERENCES ops."user"(id),
  "createdAt"   timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS backup_run_kind_started_idx ON ops.backup_run (kind, "startedAt" DESC);

CREATE TABLE IF NOT EXISTS ops.backup_object (
  bucket               text NOT NULL,
  path                 text NOT NULL,
  etag                 text NOT NULL,
  size                 bigint NOT NULL DEFAULT 0,
  "copiedAt"           timestamptz(3) NOT NULL,
  "seenAt"             timestamptz(3) NOT NULL,
  "sourceMissingSince" timestamptz(3),
  PRIMARY KEY (bucket, path, etag)
);
CREATE INDEX IF NOT EXISTS backup_object_missing_idx ON ops.backup_object ("sourceMissingSince") WHERE "sourceMissingSince" IS NOT NULL;

ALTER TABLE ops.backup_run ENABLE ROW LEVEL SECURITY;
ALTER TABLE ops.backup_object ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'backup_run' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.backup_run TO ops_app USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'backup_object' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.backup_object TO ops_app USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'backup_object' AND policyname = 'ops_maint_all') THEN
    CREATE POLICY ops_maint_all ON ops.backup_object TO ops_maint USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.backup_run TO ops_app;
-- ops_app may also delete ledger rows (the prune step in the weekly job); the rows are a copy index, not an audit.
GRANT SELECT, INSERT, UPDATE, DELETE ON ops.backup_object TO ops_app;
GRANT SELECT, DELETE ON ops.backup_object TO ops_maint;

COMMIT;
