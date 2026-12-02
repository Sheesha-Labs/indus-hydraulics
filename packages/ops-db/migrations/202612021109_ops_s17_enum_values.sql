-- Indus Operations · S17-T01 · pricing and quotation enum values (C31: ADD VALUE in its own file)
--
-- NotificationEvent + fx_moved   a quotation's cost currency moved past fx.repriceThresholdPct since it was priced
--                                (board 161, ops.fx.reprice.check); in-app to the Owner
--
-- No transaction: ALTER TYPE … ADD VALUE cannot run inside one on older servers, and no row may use a new value
-- until the deploy with the regenerated Prisma client is live (CLAUDE.md §11.5). Idempotent.

ALTER TYPE ops."NotificationEvent" ADD VALUE IF NOT EXISTS 'fx_moved';
