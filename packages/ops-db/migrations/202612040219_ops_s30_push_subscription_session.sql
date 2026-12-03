-- S30-T02 (board 181, C43): a push subscription belongs to the sign-in that made it, so revoking that session
-- (Settings › Devices) revokes its subscriptions; the browser's user agent is kept for the device list; failures
-- other than "gone" are counted. p256dh and auth are stored sealed (AES-GCM, OPS_TOKEN_KEYS) by the service.

BEGIN;

ALTER TABLE ops.push_subscription
  ADD COLUMN IF NOT EXISTS "sessionId" UUID REFERENCES ops.user_session(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "userAgent" TEXT,
  ADD COLUMN IF NOT EXISTS "failedCount" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS push_subscription_session_idx ON ops.push_subscription ("sessionId")
  WHERE "sessionId" IS NOT NULL AND "revokedAt" IS NULL;

COMMIT;
