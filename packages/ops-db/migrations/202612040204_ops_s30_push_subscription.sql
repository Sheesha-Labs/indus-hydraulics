-- S30 (boards 179-181, 56): push subscriptions, notification delivery columns, task calendar columns and the
-- preference defaults of board 181.
--   ops.push_subscription          one browser's Web Push endpoint per row (revoked when the push service says gone)
--   notification                   pushedAt, emailedAt, heldUntil (quiet hours), resolvedReason, urgent, actionLabel
--   notification_preference        channels (board 181 is a set per event: in-app, push, email, brief only, off);
--                                  `channel` stays the summary ('off' only when nothing else is chosen)
--   task                           durationMinutes, allDay, sourceKey (one generated task per source)
--   defaults                       board 181's ticks for every active user; the locked events can never be off
--                                  (CHECK on channels too); the brief is off for helpers

BEGIN;

CREATE TABLE IF NOT EXISTS ops.push_subscription (
  "id"         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId"     UUID NOT NULL REFERENCES ops."user"(id) ON DELETE CASCADE,
  "endpoint"   TEXT NOT NULL,
  "p256dh"     TEXT NOT NULL,
  "auth"       TEXT NOT NULL,
  "label"      TEXT,
  "createdAt"  TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "lastUsedAt" TIMESTAMPTZ(3),
  "failedAt"   TIMESTAMPTZ(3),
  "revokedAt"  TIMESTAMPTZ(3),
  CONSTRAINT push_subscription_endpoint_key UNIQUE ("endpoint")
);
CREATE INDEX IF NOT EXISTS push_subscription_user_idx ON ops.push_subscription ("userId") WHERE "revokedAt" IS NULL;
ALTER TABLE ops.push_subscription ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'push_subscription' AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.push_subscription TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON ops.push_subscription TO ops_app;

ALTER TABLE ops.notification
  ADD COLUMN IF NOT EXISTS "pushedAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "emailedAt" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "heldUntil" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "resolvedReason" TEXT,
  ADD COLUMN IF NOT EXISTS "urgent" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "actionLabel" TEXT;
CREATE INDEX IF NOT EXISTS notification_held_idx ON ops.notification ("heldUntil") WHERE "heldUntil" IS NOT NULL AND "pushedAt" IS NULL;

ALTER TABLE ops.notification_preference
  ADD COLUMN IF NOT EXISTS "channels" ops."DeliveryChannel"[] NOT NULL DEFAULT ARRAY['in_app']::ops."DeliveryChannel"[];
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notification_preference_forced_channels_not_off') THEN
    ALTER TABLE ops.notification_preference ADD CONSTRAINT notification_preference_forced_channels_not_off CHECK (
      NOT (event IN ('bank_detail_change', 'mailbox_disconnected', 'assistant_paused')
           AND ('off' = ANY ("channels") OR NOT ('push' = ANY ("channels"))))
    );
  END IF;
END $$;

ALTER TABLE ops.task
  ADD COLUMN IF NOT EXISTS "durationMinutes" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS "allDay" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "sourceKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS task_source_key ON ops.task ("sourceKey") WHERE "sourceKey" IS NOT NULL;

-- Board 181's defaults for every active user (a row a person already saved is kept).
INSERT INTO ops.notification_preference ("userId", event, channel, locked, channels)
SELECT u.id, d.event::ops."NotificationEvent", d.channel::ops."DeliveryChannel", d.locked,
       d.channels::ops."DeliveryChannel"[]
  FROM ops."user" u
 CROSS JOIN (VALUES
   ('new_enquiry',          'in_app', false, ARRAY['in_app', 'brief_only']),
   ('high_value_enquiry',   'in_app', false, ARRAY['in_app', 'push', 'email']),
   ('tender_deadline',      'in_app', false, ARRAY['in_app', 'push']),
   ('quote_captured',       'in_app', false, ARRAY['in_app', 'brief_only']),
   ('all_quotes_in',        'in_app', false, ARRAY['in_app', 'push']),
   ('client_replied',       'in_app', false, ARRAY['in_app', 'push']),
   ('po_received',          'in_app', false, ARRAY['in_app', 'push', 'email']),
   ('supplier_late',        'brief_only', false, ARRAY['brief_only']),
   ('payment_received',     'in_app', false, ARRAY['in_app', 'email']),
   ('bank_detail_change',   'push', true, ARRAY['in_app', 'push', 'email', 'brief_only']),
   ('assistant_paused',     'push', true, ARRAY['in_app', 'push', 'email', 'brief_only']),
   ('mailbox_disconnected', 'push', true, ARRAY['in_app', 'push', 'email', 'brief_only'])
 ) AS d(event, channel, locked, channels)
 WHERE u.status = 'active'
ON CONFLICT ("userId", event) DO NOTHING;

-- The brief is the Owner's; a helper starts without it.
INSERT INTO ops.user_preference ("userId", "briefEnabled", "updatedAt")
SELECT u.id, u.role = 'owner', now() FROM ops."user" u WHERE u.status = 'active'
ON CONFLICT ("userId") DO NOTHING;

COMMIT;
