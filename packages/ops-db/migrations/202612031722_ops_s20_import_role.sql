-- Indus Operations · S20-T02b · the temporary read role for the old website admin's tables (07-map-repo-infra §4.2).
--
-- The role itself is created ONCE BY HAND, with a password typed at the prompt (never in this file):
--   CREATE ROLE ops_import LOGIN NOINHERIT CONNECTION LIMIT 2;  \password ops_import
-- This file only grants it SELECT on the listed legacy tables (each guarded: a table that does not exist is
-- skipped), caps its connections at 2 and its statements at 30 s. It lives in the Ops folder on purpose: a file in
-- packages/db/migrations would rebuild the storefront. ops_app gets nothing on public. Dropped in S21-T02 with the
-- OPS_IMPORT_DATABASE_URL variable. Safe to run when the role does not exist (it then does nothing).

DO $$
DECLARE
  t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ops_import') THEN
    RAISE NOTICE 'role ops_import does not exist: nothing granted';
    RETURN;
  END IF;
  EXECUTE 'ALTER ROLE ops_import CONNECTION LIMIT 2';
  EXECUTE 'ALTER ROLE ops_import SET statement_timeout = ''30s''';
  EXECUTE 'GRANT USAGE ON SCHEMA public TO ops_import';
  FOREACH t IN ARRAY ARRAY[
    'accounts', 'account_contacts', 'rfqs', 'rfq_lines', 'rfq_attachments', 'quotes', 'quote_lines',
    'enquiries', 'enquiry_lines', 'enquiry_attachments', 'suppliers', 'supplier_contacts', 'supplier_offers',
    'supplier_offer_lines', 'callback_leads', 'research_runs', 'item_research_results', 'counters', 'media',
    'products'
  ] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
      EXECUTE format('GRANT SELECT ON public.%I TO ops_import', t);
    END IF;
  END LOOP;
END $$;
