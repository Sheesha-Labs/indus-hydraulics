-- S36-T04 · board 223: long jobs report progress (throttled: at most one write per 5 % or 10 s), so Today shows a
-- card for each until it finishes and the person who started it gets a note when it does.
BEGIN;

CREATE TABLE IF NOT EXISTS ops.job_progress (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind             text NOT NULL CHECK (kind IN ('mail_backfill', 'history_import', 'extraction', 'tender_read', 'capture', 'research', 'export', 'data_deletion')),
  "subjectType"    ops."RecordType",
  "subjectId"      uuid,
  label            text NOT NULL,
  unit             text NOT NULL CHECK (unit IN ('emails', 'pages', 'lines', 'records', 'files', 'steps')),
  total            int,
  done             int NOT NULL DEFAULT 0,
  extra            jsonb NOT NULL DEFAULT '{}',
  "etaSeconds"     int,
  status           text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'finished', 'failed', 'cancelled')),
  "startedById"    uuid,
  "notifyUserIds"  uuid[] NOT NULL DEFAULT '{}',
  "startedAt"      timestamptz(3) NOT NULL DEFAULT now(),
  "updatedAt"      timestamptz(3) NOT NULL DEFAULT now(),
  "finishedAt"     timestamptz(3)
);
CREATE INDEX IF NOT EXISTS job_progress_running_idx ON ops.job_progress (status, "startedAt") WHERE status = 'running';
CREATE INDEX IF NOT EXISTS job_progress_subject_idx ON ops.job_progress ("subjectType", "subjectId");
ALTER TABLE ops.job_progress ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'job_progress' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.job_progress TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.job_progress TO ops_app;

COMMIT;
