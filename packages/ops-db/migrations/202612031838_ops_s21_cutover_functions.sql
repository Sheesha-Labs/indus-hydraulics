-- S21-T01/T03 (ADR-23, ADR-26, C4): the two database functions the cutover needs from Operations.
--
-- ops.set_intake_route(route, reason)  SECURITY DEFINER: sets public.store_settings."intakeRoute" (admin · both ·
--                                       ops) and returns the previous value. The only write Operations makes to the
--                                       website's schema; ops_app keeps no table right on public. The caller records
--                                       the change (activity row, checklist step, notification) in its transaction.
-- ops.legacy_numbering_frozen()        SECURITY DEFINER, read-only: true when all three *_numbering_moved triggers
--                                       exist on public.quotes, public.enquiries and public.counters (the website
--                                       migration freeze_legacy_quote_and_enquiry_numbering, applied at the cutover). The INDUS/Q seed refuses
--                                       until it is true, so two allocators never run at once.
-- plpgsql with dynamic SQL: public.store_settings may not exist in every database (a local one).

BEGIN;

CREATE OR REPLACE FUNCTION ops.set_intake_route(p_route text, p_reason text)
  RETURNS text
  LANGUAGE plpgsql
  VOLATILE
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_prev text;
BEGIN
  IF p_route IS NULL OR p_route NOT IN ('admin', 'both', 'ops') THEN
    RAISE EXCEPTION 'set_intake_route: route must be admin, both or ops' USING ERRCODE = '22023';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'set_intake_route: a reason of 5 characters or more is required' USING ERRCODE = '22023';
  END IF;
  IF to_regclass('public.store_settings') IS NULL THEN
    RAISE EXCEPTION 'set_intake_route: public.store_settings does not exist' USING ERRCODE = '42P01';
  END IF;
  EXECUTE 'SELECT "intakeRoute" FROM public.store_settings ORDER BY id LIMIT 1 FOR UPDATE' INTO v_prev;
  IF v_prev IS NULL THEN
    RAISE EXCEPTION 'set_intake_route: no store_settings row' USING ERRCODE = 'P0002';
  END IF;
  IF v_prev <> p_route THEN
    EXECUTE 'UPDATE public.store_settings SET "intakeRoute" = $1' USING p_route;
  END IF;
  RETURN v_prev;
END;
$$;
ALTER FUNCTION ops.set_intake_route(text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION ops.set_intake_route(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops.set_intake_route(text, text) TO ops_app;

CREATE OR REPLACE FUNCTION ops.legacy_numbering_frozen()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $$
  SELECT count(*) = 3
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND NOT t.tgisinternal
     AND t.tgenabled <> 'D'
     AND (c.relname, t.tgname) IN (
       ('quotes', 'quotes_numbering_moved'),
       ('enquiries', 'enquiries_numbering_moved'),
       ('counters', 'counters_numbering_moved'))
$$;
ALTER FUNCTION ops.legacy_numbering_frozen() OWNER TO postgres;
REVOKE ALL ON FUNCTION ops.legacy_numbering_frozen() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops.legacy_numbering_frozen() TO ops_app;

COMMIT;
