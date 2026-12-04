-- S34-T01 · Settings one structure (board 212, ADR-28). Every table that carries "signoffStatus" gets
-- "signedOffById"/"signedOffAt" where missing; email templates get their signature, learning and exemplar
-- columns; ops.signoff_awaiting lists every awaiting row across those tables (a test fails when a table gains the
-- column but is missing here); ops.data_export holds Export-everything runs (one at a time); the privacy,
-- retention and export settings ship awaiting the Owner's sign-off. Idempotent.

BEGIN;

ALTER TABLE ops.ai_budget        ADD COLUMN IF NOT EXISTS "signedOffById" uuid, ADD COLUMN IF NOT EXISTS "signedOffAt" timestamptz(3);
ALTER TABLE ops.ai_model_price   ADD COLUMN IF NOT EXISTS "signedOffById" uuid, ADD COLUMN IF NOT EXISTS "signedOffAt" timestamptz(3);
ALTER TABLE ops.holiday          ADD COLUMN IF NOT EXISTS "signedOffById" uuid, ADD COLUMN IF NOT EXISTS "signedOffAt" timestamptz(3);
ALTER TABLE ops.own_bank_account ADD COLUMN IF NOT EXISTS "signedOffById" uuid, ADD COLUMN IF NOT EXISTS "signedOffAt" timestamptz(3);

ALTER TABLE ops.email_template
  ADD COLUMN IF NOT EXISTS "signatureUserId" uuid REFERENCES ops."user"(id),
  ADD COLUMN IF NOT EXISTS "learnedAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS "exemplarCount" int NOT NULL DEFAULT 0;

-- One row per value awaiting the Owner's sign-off, whatever table it lives in. Labels for settings rows are
-- resolved from the registry in code (the key is the row key).
CREATE OR REPLACE VIEW ops.signoff_awaiting WITH (security_invoker = true) AS
SELECT 'settings_entry'::text AS source_table, s.key AS row_key, s.key AS label,
       left(s.value::text, 120) AS value_preview, s."updatedAt" AS updated_at
  FROM ops.settings_entry s WHERE s."signoffStatus" = 'awaiting'
UNION ALL
SELECT 'ai_budget', to_char(b.month, 'YYYY-MM-DD'), 'AI budget · ' || to_char(b.month, 'Mon YYYY'),
       'USD ' || b."limitUsd"::text, b."updatedAt"
  FROM ops.ai_budget b WHERE b."signoffStatus" = 'awaiting'
UNION ALL
SELECT 'ai_model_price', p.model || ':' || to_char(p."effectiveFrom", 'YYYY-MM-DD'), 'Model price · ' || p.model,
       p."inputPerM"::text || ' / ' || p."outputPerM"::text || ' USD per million tokens', p."createdAt"
  FROM ops.ai_model_price p WHERE p."signoffStatus" = 'awaiting'
UNION ALL
SELECT 'holiday', h.id::text, h.name || ' · ' || to_char(h.date, 'DD Mon YYYY'), h.country || ' · ' || h.kind, h."createdAt"
  FROM ops.holiday h WHERE h."signoffStatus" = 'awaiting'
UNION ALL
SELECT 'autopilot_action_def', d.key, d.label, NULL, NULL::timestamptz
  FROM ops.autopilot_action_def d WHERE d."signoffStatus" = 'awaiting'
UNION ALL
SELECT 'autopilot_setting', a."actionKey", coalesce(d.label, a."actionKey"), a.level::text, a."updatedAt"
  FROM ops.autopilot_setting a LEFT JOIN ops.autopilot_action_def d ON d.key = a."actionKey"
 WHERE a."signoffStatus" = 'awaiting'
UNION ALL
SELECT 'document_template', t.id::text, t.name, t.kind::text, t."createdAt"
  FROM ops.document_template t WHERE t."signoffStatus" = 'awaiting'
UNION ALL
SELECT 'email_template', e.key, e.label, left(e."subjectTemplate", 120), e."updatedAt"
  FROM ops.email_template e WHERE e."signoffStatus" = 'awaiting' AND e."archivedAt" IS NULL
UNION ALL
SELECT 'guardrail', g.key, g.label, left(g.params::text, 120), g."updatedAt"
  FROM ops.guardrail g WHERE g."signoffStatus" = 'awaiting'
UNION ALL
SELECT 'number_sequence', n.key, n.label, NULL, n."updatedAt"
  FROM ops.number_sequence n WHERE n."signoffStatus" = 'awaiting'
UNION ALL
-- Bank accounts: the bank and currency only, never the account details.
SELECT 'own_bank_account', o.id::text, o."bankName" || ' · ' || o.currency, NULL, o."updatedAt"
  FROM ops.own_bank_account o WHERE o."signoffStatus" = 'awaiting' AND o."archivedAt" IS NULL
UNION ALL
SELECT 'sending_rule', r.kind::text, 'Sending rule · ' || replace(r.kind::text, '_', ' '), r."fromRole"::text, r."updatedAt"
  FROM ops.sending_rule r WHERE r."signoffStatus" = 'awaiting'
UNION ALL
SELECT 'terms_clause', c.id::text, c.title, left(c.body, 120), c."updatedAt"
  FROM ops.terms_clause c WHERE c."signoffStatus" = 'awaiting' AND c."archivedAt" IS NULL
UNION ALL
SELECT 'terms_preset', t.id::text, t.name, left(t.description, 120), NULL::timestamptz
  FROM ops.terms_preset t WHERE t."signoffStatus" = 'awaiting' AND t."archivedAt" IS NULL;

GRANT SELECT ON ops.signoff_awaiting TO ops_app;

CREATE TABLE IF NOT EXISTS ops.data_export (
  "id"             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "status"         text NOT NULL DEFAULT 'queued' CHECK ("status" IN ('queued', 'running', 'done', 'failed', 'expired')),
  "requestedById"  uuid NOT NULL REFERENCES ops."user"(id),
  "startedAt"      timestamptz(3),
  "finishedAt"     timestamptz(3),
  "sizeBytes"      bigint,
  "partFileIds"    uuid[] NOT NULL DEFAULT '{}',
  "manifestFileId" uuid,
  "linkTokenHash"  text,
  "linkExpiresAt"  timestamptz(3),
  "counts"         jsonb NOT NULL DEFAULT '{}',
  "error"          text,
  "createdAt"      timestamptz(3) NOT NULL DEFAULT now()
);
-- Only one export queued or running at a time.
CREATE UNIQUE INDEX IF NOT EXISTS data_export_one_active ON ops.data_export ((true)) WHERE "status" IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS data_export_created_idx ON ops.data_export ("createdAt" DESC);
ALTER TABLE ops.data_export ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'data_export' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.data_export TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.data_export TO ops_app;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('privacy.ai_statement', '{"text":"To read emails and documents, Indus Operations sends their text to Anthropic''s API. Under Anthropic''s commercial terms, data sent through the API is not used to train its models. Anthropic keeps API inputs and outputs only for a limited period for abuse monitoring, then deletes them. Supplier research sends part descriptions, never client names, to Anthropic''s web search.","checkedAt":null,"sourceUrls":[]}', 0, true, 'awaiting', now()),
  ('privacy.data_region', '{"database":"Supabase ap-south-1 (Mumbai)","functions":"Vercel bom1 (Mumbai)","confirmedAt":null}', 0, true, 'awaiting', now()),
  ('retention.purge_mode', '{"mode":"dry_run"}', 0, true, 'awaiting', now()),
  ('export.link_hours', '{"hours":24}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
