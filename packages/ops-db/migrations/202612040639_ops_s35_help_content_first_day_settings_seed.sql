-- S35-T01 (boards 224–227) · help content lives in the database: help_article gains its kind (how-to, tip,
-- empty-state copy), the pages it belongs to, order, sign-off and version, and a search vector; enquiries can be
-- walk-through dry runs (recorded in ops.walkthrough); the first-hour checklist rows; the onboarding settings,
-- awaiting sign-off; ops.signoff_awaiting gains help_article. Idempotent.

BEGIN;

ALTER TABLE ops.help_article
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'how_to',
  ADD COLUMN IF NOT EXISTS "pageKeys" text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS position int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "signoffStatus" text NOT NULL DEFAULT 'awaiting',
  ADD COLUMN IF NOT EXISTS "signedOffById" uuid,
  ADD COLUMN IF NOT EXISTS "signedOffAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS version int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "updatedById" uuid;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'help_article_kind_check') THEN
    ALTER TABLE ops.help_article ADD CONSTRAINT help_article_kind_check CHECK (kind IN ('how_to', 'tip', 'empty_state'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'help_article_signoff_check') THEN
    ALTER TABLE ops.help_article ADD CONSTRAINT help_article_signoff_check CHECK ("signoffStatus" IN ('awaiting', 'signed_off', 'not_required'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'ops' AND table_name = 'help_article' AND column_name = 'searchTsv') THEN
    ALTER TABLE ops.help_article ADD COLUMN "searchTsv" tsvector GENERATED ALWAYS AS (
      setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(body, '')), 'B')
    ) STORED;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS help_article_search_gin ON ops.help_article USING gin ("searchTsv");
CREATE INDEX IF NOT EXISTS help_article_pages_gin ON ops.help_article USING gin ("pageKeys");
CREATE INDEX IF NOT EXISTS help_article_kind_section_idx ON ops.help_article (kind, section);

ALTER TABLE ops.enquiry ADD COLUMN IF NOT EXISTS "isDryRun" boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS enquiry_dry_run_idx ON ops.enquiry ("createdAt") WHERE "isDryRun";

-- The walk-through: which email the Owner tried, and the dry-run enquiry made from it.
CREATE TABLE IF NOT EXISTS ops.walkthrough (
  "id"            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "messageId"     uuid NOT NULL UNIQUE REFERENCES ops.mail_message(id),
  "enquiryId"     uuid REFERENCES ops.enquiry(id),
  "startedById"   uuid NOT NULL REFERENCES ops."user"(id),
  "createdAt"     timestamptz(3) NOT NULL DEFAULT now(),
  "archivedAt"    timestamptz(3)
);
ALTER TABLE ops.walkthrough ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'walkthrough' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.walkthrough TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON ops.walkthrough TO ops_app;

INSERT INTO ops.checklist_item (checklist, key, label, position, "ownerOnly", status)
SELECT 'first_hour'::ops."ChecklistKind", v.key, v.label, v.position, true, 'todo'::ops."ChecklistItemStatus"
  FROM (VALUES ('mailboxes', 'Connect sales@ and purchase@', 1),
               ('history_import', 'Bring in your history', 2),
               ('first_enquiry', 'Try it on one enquiry', 3),
               ('first_rfq', 'Approve the first RFQ', 4)) AS v(key, label, position)
 WHERE NOT EXISTS (SELECT 1 FROM ops.checklist_item c WHERE c.checklist = 'first_hour' AND c.key = v.key);

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('onboarding.walkthrough_mode', '{"mode":"dry_run"}', 0, true, 'awaiting', now()),
  ('onboarding.walkthrough_address', '{"address":null}', 0, true, 'awaiting', now()),
  ('onboarding.first_hour_dismissed', '{"dismissed":false}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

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
  FROM ops.terms_preset t WHERE t."signoffStatus" = 'awaiting' AND t."archivedAt" IS NULL
UNION ALL
SELECT 'help_article', h.slug, h.title, left(h.body, 120), h."updatedAt"
  FROM ops.help_article h WHERE h."signoffStatus" = 'awaiting';

GRANT SELECT ON ops.signoff_awaiting TO ops_app;

COMMIT;
