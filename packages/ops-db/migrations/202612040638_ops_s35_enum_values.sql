-- S35-T01 · a send for a walk-through (dry-run) enquiry is recorded but never leaves; mail forwarded to the
-- walk-through address is its own class. No transaction (ADD VALUE). Apply first.
ALTER TYPE ops."OutboundStatus" ADD VALUE IF NOT EXISTS 'suppressed_dry_run';
ALTER TYPE ops."MailClass" ADD VALUE IF NOT EXISTS 'walkthrough_forward';
