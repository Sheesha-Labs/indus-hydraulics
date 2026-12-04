-- S36-T01 · board 220: the AI provider's circuit breaker, and the thresholds and copy the connection banners use.
--
--   ops.provider_circuit   one row per provider (anthropic, zoho_books): closed / open / half_open, when it
--                          opened, the last failure and the next probe. An open circuit parks Assistant runs
--                          (nothing is lost, nothing fails) until a probe succeeds.
--   settings system.states retry schedule (2, 4, 8 minutes), probe interval, when Zoho counts as failing, when
--                          the day's CBUAE rates count as late, and the Zoho banner copy (content, awaiting
--                          the Owner's sign-off, open item P24).

BEGIN;

CREATE TABLE IF NOT EXISTS ops.provider_circuit (
  provider               ops."IntegrationProvider" PRIMARY KEY,
  state                  text NOT NULL DEFAULT 'closed' CHECK (state IN ('closed', 'open', 'half_open')),
  "openedAt"             timestamptz(3),
  "lastFailureAt"        timestamptz(3),
  "lastFailureCode"      text,
  "consecutiveFailures"  int NOT NULL DEFAULT 0,
  "nextProbeAt"          timestamptz(3),
  "lastSuccessAt"        timestamptz(3),
  "updatedAt"            timestamptz(3) NOT NULL DEFAULT now(),
  version                int NOT NULL DEFAULT 0
);
ALTER TABLE ops.provider_circuit ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'provider_circuit' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.provider_circuit TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, UPDATE ON ops.provider_circuit TO ops_app;

INSERT INTO ops.provider_circuit (provider) VALUES ('anthropic'), ('zoho_books') ON CONFLICT (provider) DO NOTHING;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('system.states', '{"aiRetryMinutes":[2,4,8],"aiProbeMinutes":2,"zohoFailingAfterMinutes":45,"fxStaleAfter":"10:30","zohoFailingCopy":"Zoho Books sync failing since {since}. Invoices and payments are not updating. Zoho says: “{zohoMessage}”."}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
