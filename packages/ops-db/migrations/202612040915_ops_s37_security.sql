-- S37-T01 security review: grants and role re-assertions. Idempotent; contains only what the review found plus
-- the standing REVOKEs (apps/ops/docs/security-review-2026-12.md, finding SR-04).
--
-- Found: 11 functions in schema ops were executable by PUBLIC (and so by anon and authenticated). The S00
-- `ALTER DEFAULT PRIVILEGES IN SCHEMA ops REVOKE ... ON FUNCTIONS FROM PUBLIC` cannot remove the global default
-- EXECUTE grant (a per-schema default can only add), so every function created later without its own
-- `REVOKE ALL ... FROM PUBLIC` kept it. Not reachable today (anon has no USAGE on ops and ops is not exposed to
-- PostgREST), but one schema grant away from it. Each such function keeps exactly the roles that could call it
-- (ops_app and ops_maint, by name instead of through PUBLIC) and loses PUBLIC, anon and authenticated.
-- Not found and so not changed: RLS (on for every ops table), table and sequence grants to anon/authenticated/
-- PUBLIC (none), append-only grants (INSERT, SELECT only, guard trigger present), role attributes.

DO $$
DECLARE
  f record;
  r text;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'ops'
      AND p.prokind IN ('f', 'p')
      AND has_function_privilege('public', p.oid, 'EXECUTE')
      AND EXISTS (
        SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0
      )
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO ops_app, ops_maint', f.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f.sig);
  END LOOP;

  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA ops FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA ops FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA ops FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ops FROM %I', r);
    END IF;
  END LOOP;
END $$;

REVOKE ALL ON SCHEMA ops FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA ops FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA ops FROM PUBLIC;

-- Role re-assertions (ADR-04 budget). Values as set in S00 and S03. SUPERUSER and BYPASSRLS can be changed only
-- by a superuser, which the migration role is not on Supabase; grants.db.test.ts asserts both are off.
ALTER ROLE ops_app CONNECTION LIMIT 15;
ALTER ROLE ops_maint CONNECTION LIMIT 2;
ALTER ROLE ops_app SET statement_timeout = '15s';
ALTER ROLE ops_app SET search_path = ops;
ALTER ROLE ops_maint SET search_path = ops;
