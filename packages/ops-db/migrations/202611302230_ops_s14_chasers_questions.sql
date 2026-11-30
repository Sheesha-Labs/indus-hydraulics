-- Indus Operations · S14-T00 · chasers, RFQ changes, withdrawals and the supplier question relay
--
--   rfq_chaser              one row per (recipient, chaser n), n 1..3: the chaser timeline of board 138 and the
--                           proposal key "one proposal per (rfq, n)". Status planned → proposed → scheduled → sent,
--                           or skipped / cancelled.
--   supplier_rfq_recipient  the reply-by pause while a question is open (the date before the pause, kept to resume
--                           from), the escalation task after the last chaser, and an alternate contact proposed as
--                           a CC on the next message (an out-of-office stand-in).
--   supplier_rfq            how it was withdrawn: a polite note or quietly.
--   rfq_change              the change follow-up's own status, the recipients deferred until back from leave, and
--                           the emails it queued.
--   supplier_question       the answer, where it came from, the relay and share actions, whether a re-quote was
--                           asked, and the verbatim span of the question.
--   client_question         printed under the line on the client quotation once answered (board 64).
--   enquiry                 the board 64 routing toggles.
--   sending_rule            the S14 kinds: supplier_question_relay is client-bound (sales@, client thread; the S00
--                           seed said supplier); supplier_rfq_change, supplier_rfq_withdrawal and client_answer_share
--                           go from purchase@ in the supplier's RFQ thread.
--
-- Idempotent throughout. The sending-rule correction touches the seeded row only while it still holds the seeded
-- value, so an Owner's edit is kept.

BEGIN;

CREATE TABLE IF NOT EXISTS ops.rfq_chaser (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "rfqId"       uuid NOT NULL REFERENCES ops.supplier_rfq(id) ON DELETE CASCADE,
  "recipientId" uuid NOT NULL REFERENCES ops.supplier_rfq_recipient(id) ON DELETE CASCADE,
  n             smallint NOT NULL CHECK (n BETWEEN 1 AND 3),
  "dueAt"       timestamptz(3) NOT NULL,
  status        text NOT NULL DEFAULT 'planned'
                CHECK (status IN ('planned', 'proposed', 'scheduled', 'sent', 'skipped', 'cancelled')),
  "actionId"    uuid REFERENCES ops.assistant_action(id) ON DELETE SET NULL,
  "outboundId"  uuid REFERENCES ops.outbound_email(id) ON DELETE SET NULL,
  "skipReason"  text,
  "createdAt"   timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT rfq_chaser_recipient_n_key UNIQUE ("recipientId", n),
  -- A skipped or cancelled chaser always says why.
  CONSTRAINT rfq_chaser_skip_reason_check
    CHECK (status NOT IN ('skipped', 'cancelled') OR "skipReason" IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS rfq_chaser_status_due_idx ON ops.rfq_chaser (status, "dueAt");
CREATE INDEX IF NOT EXISTS rfq_chaser_rfq_idx ON ops.rfq_chaser ("rfqId", n);

ALTER TABLE ops.supplier_rfq_recipient
  ADD COLUMN IF NOT EXISTS "replyByPausedAt"     timestamptz(3),
  ADD COLUMN IF NOT EXISTS "replyByBeforePause"  date,
  ADD COLUMN IF NOT EXISTS "escalationTaskId"    uuid REFERENCES ops.task(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "proposedCcContactId" uuid REFERENCES ops.contact(id) ON DELETE SET NULL;

ALTER TABLE ops.supplier_rfq
  ADD COLUMN IF NOT EXISTS "withdrawMode" text;

ALTER TABLE ops.rfq_change
  ADD COLUMN IF NOT EXISTS status                 text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS "deferredRecipientIds" uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "outboundIds"          uuid[] NOT NULL DEFAULT '{}';

ALTER TABLE ops.supplier_question
  ADD COLUMN IF NOT EXISTS "answerText"       text,
  ADD COLUMN IF NOT EXISTS "answerSource"     text,
  ADD COLUMN IF NOT EXISTS "relayActionId"    uuid REFERENCES ops.assistant_action(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "shareActionId"    uuid REFERENCES ops.assistant_action(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "requoteRequested" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "quoteSpan"        jsonb;

ALTER TABLE ops.client_question
  ADD COLUMN IF NOT EXISTS "printOnQuotation" boolean NOT NULL DEFAULT false;

ALTER TABLE ops.enquiry
  ADD COLUMN IF NOT EXISTS "questionRouting" jsonb NOT NULL
    DEFAULT '{"answerFromEnquiry":true,"waitForClient":true,"shareWithAllOnLine":true}';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_rfq_withdraw_mode_check') THEN
    ALTER TABLE ops.supplier_rfq ADD CONSTRAINT supplier_rfq_withdraw_mode_check
      CHECK ("withdrawMode" IS NULL OR "withdrawMode" IN ('note', 'quiet'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rfq_change_status_check') THEN
    ALTER TABLE ops.rfq_change ADD CONSTRAINT rfq_change_status_check
      CHECK (status IN ('draft', 'proposed', 'sent', 'partially_sent', 'cancelled'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_question_answer_source_check') THEN
    ALTER TABLE ops.supplier_question ADD CONSTRAINT supplier_question_answer_source_check
      CHECK ("answerSource" IS NULL OR "answerSource" IN ('client', 'enquiry', 'indus'));
  END IF;
  -- An answer always says where it came from.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_question_answer_has_source_check') THEN
    ALTER TABLE ops.supplier_question ADD CONSTRAINT supplier_question_answer_has_source_check
      CHECK ("answerText" IS NULL OR "answerSource" IS NOT NULL);
  END IF;
  -- The pause keeps the date it paused from; both or neither.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_rfq_recipient_pause_check') THEN
    ALTER TABLE ops.supplier_rfq_recipient ADD CONSTRAINT supplier_rfq_recipient_pause_check
      CHECK ("replyByPausedAt" IS NULL OR "replyByBeforePause" IS NOT NULL);
  END IF;
  -- The board 64 toggles, all three, booleans only.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'enquiry_question_routing_check') THEN
    ALTER TABLE ops.enquiry ADD CONSTRAINT enquiry_question_routing_check CHECK (
      jsonb_typeof("questionRouting" -> 'answerFromEnquiry') = 'boolean'
      AND jsonb_typeof("questionRouting" -> 'waitForClient') = 'boolean'
      AND jsonb_typeof("questionRouting" -> 'shareWithAllOnLine') = 'boolean');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS supplier_question_recipient_idx ON ops.supplier_question ("recipientId", status);
CREATE INDEX IF NOT EXISTS supplier_rfq_recipient_paused_idx
  ON ops.supplier_rfq_recipient ("replyByPausedAt") WHERE "replyByPausedAt" IS NOT NULL;

-- RLS, policy and exact grants for the new table.
ALTER TABLE ops.rfq_chaser ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'ops' AND tablename = 'rfq_chaser'
                 AND policyname = 'ops_app_all') THEN
    CREATE POLICY ops_app_all ON ops.rfq_chaser AS PERMISSIVE FOR ALL TO ops_app USING (true) WITH CHECK (true);
  END IF;
END $$;
REVOKE ALL ON ops.rfq_chaser FROM ops_app;
GRANT SELECT, INSERT, UPDATE ON ops.rfq_chaser TO ops_app;

-- Sending rules (board 87) for the S14 kinds.
UPDATE ops.sending_rule
   SET "fromRole" = 'client', "ccRole" = NULL, "threadMode" = 'client_thread', "updatedAt" = now()
 WHERE kind = 'supplier_question_relay' AND "fromRole" = 'supplier' AND "threadMode" = 'rfq_thread';

INSERT INTO ops.sending_rule ("kind", "fromRole", "ccRole", "ccSpecial", "threadMode", "updatedAt") VALUES
  ('supplier_rfq_change',     'supplier', 'client', NULL, 'rfq_thread', now()),
  ('supplier_rfq_withdrawal', 'supplier', 'client', NULL, 'rfq_thread', now()),
  ('client_answer_share',     'supplier', 'client', NULL, 'rfq_thread', now())
ON CONFLICT DO NOTHING;

COMMIT;
