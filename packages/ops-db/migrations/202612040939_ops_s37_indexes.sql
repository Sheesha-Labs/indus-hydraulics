-- S37-T02 · indexes from the list-screen query review on the volume seed (apps/ops/docs/capacity.md).
--
-- Apply with psql -v ON_ERROR_STOP=1 -f (statement by statement). Do not apply with prisma db execute:
-- CONCURRENTLY cannot run inside the implicit transaction of a multi-statement request. Afterwards
-- `select indexrelid::regclass from pg_index where not indisvalid;` must be empty. Each is mirrored in
-- schema.prisma by its map name (the WHERE clause lives here only, like the earlier partial indexes).

-- Review › Done today ("decided by me", newest first): a sequential scan over every action before.
CREATE INDEX CONCURRENTLY IF NOT EXISTS assistant_action_decided_by_idx ON ops.assistant_action ("decidedById", "decidedAt" DESC) WHERE "decidedAt" IS NOT NULL;

-- Assistant log, the "decision" branch of assistant_log_v: a person's decisions in a time window.
CREATE INDEX CONCURRENTLY IF NOT EXISTS assistant_action_event_user_at_idx ON ops.assistant_action_event (at) WHERE "actorKind" = 'user';

-- Assistant log, the "manual" branch of assistant_log_v: a person's edits not tied to an action, in a time window.
CREATE INDEX CONCURRENTLY IF NOT EXISTS activity_event_user_manual_at_idx ON ops.activity_event (at) WHERE "actionId" IS NULL AND "actorKind" = 'user';

-- Review › Done today: the "failed or unknown send" branch checks outbound_email by action for each candidate row.
CREATE INDEX CONCURRENTLY IF NOT EXISTS outbound_email_action_idx ON ops.outbound_email ("actionId") WHERE "actionId" IS NOT NULL;

-- Today › Came in (client and supplier mail), Mail › not business today and the pipeline backlog: live inbound mail
-- by arrival. The slowest ops_app statement in production (mean 158 ms) before this.
CREATE INDEX CONCURRENTLY IF NOT EXISTS mail_message_live_inbound_received_idx ON ops.mail_message ("receivedAt" DESC) WHERE direction = 'inbound' AND origin = 'live';
