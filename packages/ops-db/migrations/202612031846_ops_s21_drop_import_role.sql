-- Indus Operations · S21-T02 (ADR-26 step 3; 07-map-repo-infra §4.2): drop the temporary read role for the old
-- website admin's tables once the final legacy delta import has been reviewed (cutover checklist step 3).
-- Revokes everything ops_import was granted in 202612031722_ops_s20_import_role.sql, ends its sessions and drops
-- it. Remove OPS_IMPORT_DATABASE_URL from the indus-operations project at the same time. Safe to run when the role
-- does not exist (it then does nothing). Applied by hand after the review, never before.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ops_import') THEN
    RAISE NOTICE 'role ops_import does not exist: nothing to drop';
    RETURN;
  END IF;
  PERFORM pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = 'ops_import';
  EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ops_import';
  EXECUTE 'REVOKE USAGE ON SCHEMA public FROM ops_import';
  EXECUTE 'ALTER ROLE ops_import RESET ALL';
  EXECUTE 'DROP ROLE ops_import';
END $$;
