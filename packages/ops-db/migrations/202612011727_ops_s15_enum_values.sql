-- Indus Operations · S15-T00 · supplier quote capture enum values (C31: ADD VALUE in its own file)
--
-- QuoteExceptionKind + price_basis_conversion   "EUR 1.385,00 per set of 2 → 692.50 per piece" (board 143)
--                    + uom_conversion           per reel / per metre (board 143)
--                    + kit_covers_lines         one captured line priced for two RFQ lines (board 143)
--                    + unmatched_line           a look-alike part (30222 vs 32222) that maps to nothing (board 143)
--                    + fx_stale                 no Central Bank rate within the lock age (board 146)
-- FxSource           + cbuae_monthly            rates back-filled from the CBUAE monthly PDF
--
-- No transaction: ALTER TYPE … ADD VALUE cannot run inside one on older servers, and no row may use a new
-- value until the deploy with the regenerated Prisma client is live (CLAUDE.md §11.5). Idempotent.

ALTER TYPE ops."QuoteExceptionKind" ADD VALUE IF NOT EXISTS 'price_basis_conversion';
ALTER TYPE ops."QuoteExceptionKind" ADD VALUE IF NOT EXISTS 'uom_conversion';
ALTER TYPE ops."QuoteExceptionKind" ADD VALUE IF NOT EXISTS 'kit_covers_lines';
ALTER TYPE ops."QuoteExceptionKind" ADD VALUE IF NOT EXISTS 'unmatched_line';
ALTER TYPE ops."QuoteExceptionKind" ADD VALUE IF NOT EXISTS 'fx_stale';

ALTER TYPE ops."FxSource" ADD VALUE IF NOT EXISTS 'cbuae_monthly';
