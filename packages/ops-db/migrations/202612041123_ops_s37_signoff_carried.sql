-- S37-T06 · sign-off carry (ADR-28): the Owner may carry a default to after launch with a note and a review date,
-- instead of confirming it now. A new enum value ships ahead of the code (no row uses it until the S37 deploy is
-- live); every table with a signoffStatus gets the note and the review date. The awaiting view is unchanged:
-- carried rows leave the awaiting list and appear under "Carried" on Settings home. The carrier is recorded in
-- "signoffCarriedById" (signedOffById stays for signed_off only), and the four text signoffStatus CHECKs widen.

ALTER TYPE ops."SignoffStatus" ADD VALUE IF NOT EXISTS 'carried';

DO $$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT table_name FROM information_schema.columns
    WHERE table_schema = 'ops' AND column_name = 'signoffStatus'
      AND table_name IN (SELECT tablename FROM pg_tables WHERE schemaname = 'ops')
  LOOP
    EXECUTE format('ALTER TABLE ops.%I ADD COLUMN IF NOT EXISTS "signoffNote" text', t);
    EXECUTE format('ALTER TABLE ops.%I ADD COLUMN IF NOT EXISTS "signoffReviewOn" date', t);
    -- Who carried it: separate from signedOffById, which the *_signoff_consistent checks tie to signed_off.
    EXECUTE format('ALTER TABLE ops.%I ADD COLUMN IF NOT EXISTS "signoffCarriedById" uuid', t);
  END LOOP;
END $$;

-- The tables whose signoffStatus is text keep a CHECK of allowed values: widen it to carried.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['holiday', 'ai_model_price', 'ai_budget', 'help_article'] LOOP
    EXECUTE format('ALTER TABLE ops.%I DROP CONSTRAINT IF EXISTS %I', t, t || '_signoff_check');
    EXECUTE format(
      'ALTER TABLE ops.%I ADD CONSTRAINT %I CHECK ("signoffStatus" IN (''awaiting'', ''signed_off'', ''carried'', ''not_required''))',
      t, t || '_signoff_check');
  END LOOP;
END $$;
