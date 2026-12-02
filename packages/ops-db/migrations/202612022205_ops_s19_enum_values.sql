-- Indus Operations · S19-T01 · website intake enum values (C31: ADD VALUE in its own file)
--
-- OutboundKind + visitor_callback_missed   "We tried to call you" to a website visitor (system sender, S19-T04)
-- NotificationEvent + intake_not_reaching  website submissions have stopped reaching Operations (S19-T03 health)
-- IntakeSource + website                    a website RFQ's message and files, read by #5 like a paste (S19-T03)
--
-- No transaction: ALTER TYPE … ADD VALUE cannot run inside one on older servers, and no row may use a new value
-- until the deploy with the regenerated Prisma client is live (CLAUDE.md §11.5). Idempotent.

ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'visitor_callback_missed';
ALTER TYPE ops."NotificationEvent" ADD VALUE IF NOT EXISTS 'intake_not_reaching';
ALTER TYPE ops."IntakeSource" ADD VALUE IF NOT EXISTS 'website';
