-- S36-T03 · board 222: every send failure is classified, and every person's decision on it is recorded. A retry
-- is always a new outbound row (new idempotency key, attempt number + 1). Two people's edits to the same proposal
-- become an edit_conflict to resolve.
BEGIN;

ALTER TABLE ops.outbound_email ADD COLUMN IF NOT EXISTS "failureKind" text;
ALTER TABLE ops.outbound_email ADD COLUMN IF NOT EXISTS "failureDetail" jsonb;
ALTER TABLE ops.outbound_email ADD COLUMN IF NOT EXISTS "smtpCode" text;
ALTER TABLE ops.outbound_email ADD COLUMN IF NOT EXISTS "attemptNo" smallint NOT NULL DEFAULT 1;
ALTER TABLE ops.outbound_email ADD COLUMN IF NOT EXISTS decision text;
ALTER TABLE ops.outbound_email ADD COLUMN IF NOT EXISTS "decisionById" uuid REFERENCES ops."user"(id);
ALTER TABLE ops.outbound_email ADD COLUMN IF NOT EXISTS "decisionAt" timestamptz(3);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'outbound_email_failure_kind_check') THEN
    ALTER TABLE ops.outbound_email ADD CONSTRAINT outbound_email_failure_kind_check CHECK ("failureKind" IS NULL OR "failureKind" IN
      ('not_dispatched', 'mailbox_unavailable', 'rejected_recipient', 'rejected_spam', 'too_large', 'bounced', 'ambiguous', 'stale', 'render_failed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'outbound_email_decision_check') THEN
    ALTER TABLE ops.outbound_email ADD CONSTRAINT outbound_email_decision_check CHECK (decision IS NULL OR decision IN
      ('resent', 'resent_alternate', 'marked_sent', 'cancelled', 'sent_as_link', 'dropped_attachments', 'fixed_contact', 'removed_recipient'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS outbound_email_failure_open_idx ON ops.outbound_email ("failureKind")
  WHERE "failureKind" IS NOT NULL AND decision IS NULL;

CREATE TABLE IF NOT EXISTS ops.edit_conflict (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "actionId"      uuid NOT NULL REFERENCES ops.assistant_action(id),
  "subjectType"   ops."RecordType",
  "subjectId"     uuid,
  "baseVersion"   int NOT NULL,
  "mineVersion"   int NOT NULL,
  "theirsVersion" int NOT NULL,
  base            jsonb NOT NULL,
  mine            jsonb NOT NULL,
  theirs          jsonb NOT NULL,
  "mineById"      uuid NOT NULL,
  "theirsById"    uuid NOT NULL,
  "theirsAt"      timestamptz(3) NOT NULL,
  resolution      text CHECK (resolution IS NULL OR resolution IN ('theirs', 'mine', 'merge')),
  merged          jsonb,
  "resolvedById"  uuid,
  "resolvedAt"    timestamptz(3),
  "createdAt"     timestamptz(3) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS edit_conflict_open_one ON ops.edit_conflict ("actionId") WHERE resolution IS NULL;
ALTER TABLE ops.edit_conflict ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'edit_conflict' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.edit_conflict TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT ON ops.edit_conflict TO ops_app;
GRANT UPDATE (resolution, merged, "resolvedById", "resolvedAt") ON ops.edit_conflict TO ops_app;

COMMIT;
