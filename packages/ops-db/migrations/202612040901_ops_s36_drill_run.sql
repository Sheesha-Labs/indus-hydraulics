-- S36-T05 · failure drills: one row per drill run (outside production; S37's rotation and restore drills are the
-- only production rows). What was seen and when, how long to detect and to recover.
BEGIN;

CREATE TABLE IF NOT EXISTS ops.drill_run (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  drill               text NOT NULL CHECK (drill IN ('token_revocation', 'pubsub_outage', 'anthropic_529', 'zoho_429', 'pool_saturation', 'key_rotation', 'doc_token_rotation', 'restore')),
  environment         text NOT NULL CHECK (environment IN ('local', 'preview_branch', 'production')),
  "startedAt"         timestamptz(3) NOT NULL,
  "finishedAt"        timestamptz(3),
  outcome             text CHECK (outcome IN ('passed', 'failed', 'partial')),
  observations        jsonb NOT NULL DEFAULT '[]',
  "timeToDetectSec"   int,
  "timeToRecoverSec"  int,
  "runById"           uuid,
  notes               text,
  "createdAt"         timestamptz(3) NOT NULL DEFAULT now()
);
ALTER TABLE ops.drill_run ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'drill_run' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.drill_run TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.drill_run TO ops_app;

COMMIT;
