-- Indus Operations · S18-T01 · client page enum values (C31: ADD VALUE in its own file)
--
-- NotificationEvent + quotation_viewed          the first online open of a quotation (C39, low priority, in-app)
-- NotificationEvent + payment_advice_uploaded   a client uploaded a payment advice on a proforma page; unverified,
--                                               checked against Zoho by a person (ADR-17)
--
-- No transaction: ALTER TYPE … ADD VALUE cannot run inside one on older servers, and no row may use a new value
-- until the deploy with the regenerated Prisma client is live (CLAUDE.md §11.5). Idempotent.

ALTER TYPE ops."NotificationEvent" ADD VALUE IF NOT EXISTS 'quotation_viewed';
ALTER TYPE ops."NotificationEvent" ADD VALUE IF NOT EXISTS 'payment_advice_uploaded';
