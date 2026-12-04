-- S33-T01 · Reports: working-day arithmetic in SQL, the same rules as ops-core/calendar (and tested against it).
--
--   ops.is_working_day(date, country)                 weekend days from the setting calendar.country_weekends
--                                                     (byCountry, else default), and ops.holiday rows of kind
--                                                     public_holiday or closure for the country
--   ops.add_working_days(timestamptz, n, country, tz) the first working day on or after the local date, then n more,
--                                                     keeping the local time of day
--   ops.working_minutes_between(from, to, country, tz) desk hours only (send.timing.clientHours); a ramadan row's
--                                                     hours replace them for that day (send.timing.ramadanHours
--                                                     when the row has none)
--
-- STABLE, SECURITY INVOKER, search_path ops; loops are bounded (400 days). Idempotent.

CREATE OR REPLACE FUNCTION ops.is_working_day(p_date date, p_country char(2) DEFAULT 'AE')
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ops, pg_catalog
AS $$
  SELECT NOT EXISTS (
           SELECT 1
             FROM jsonb_array_elements_text(
                    coalesce(
                      (SELECT s.value -> 'byCountry' -> p_country FROM ops.settings_entry s WHERE s.key = 'calendar.country_weekends'),
                      (SELECT s.value -> 'default' FROM ops.settings_entry s WHERE s.key = 'calendar.country_weekends'),
                      '[0,6]'::jsonb
                    )
                  ) w(d)
            WHERE w.d::int = extract(dow FROM p_date)::int
         )
     AND NOT EXISTS (
           SELECT 1 FROM ops.holiday h
            WHERE h.country = p_country AND h.date = p_date AND h.kind IN ('public_holiday', 'closure')
         )
$$;

CREATE OR REPLACE FUNCTION ops.add_working_days(
  p_from timestamptz,
  p_days int,
  p_country char(2) DEFAULT 'AE',
  p_tz text DEFAULT 'Asia/Dubai'
)
RETURNS timestamptz
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ops, pg_catalog
AS $$
DECLARE
  v_local timestamp := p_from AT TIME ZONE p_tz;
  v_day date := v_local::date;
  v_left int := greatest(coalesce(p_days, 0), 0);
  v_guard int := 0;
BEGIN
  IF p_from IS NULL THEN
    RETURN NULL;
  END IF;
  WHILE NOT ops.is_working_day(v_day, p_country) AND v_guard < 400 LOOP
    v_day := v_day + 1;
    v_guard := v_guard + 1;
  END LOOP;
  WHILE v_left > 0 AND v_guard < 800 LOOP
    v_day := v_day + 1;
    v_guard := v_guard + 1;
    IF ops.is_working_day(v_day, p_country) THEN
      v_left := v_left - 1;
    END IF;
  END LOOP;
  RETURN (v_day + v_local::time) AT TIME ZONE p_tz;
END;
$$;

CREATE OR REPLACE FUNCTION ops.working_minutes_between(
  p_from timestamptz,
  p_to timestamptz,
  p_country char(2) DEFAULT 'AE',
  p_tz text DEFAULT 'Asia/Dubai'
)
RETURNS int
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ops, pg_catalog
AS $$
DECLARE
  v_timing jsonb := (SELECT s.value FROM ops.settings_entry s WHERE s.key = 'send.timing');
  v_start text := coalesce(v_timing -> 'clientHours' ->> 'start', '09:00');
  v_end text := coalesce(v_timing -> 'clientHours' ->> 'end', '18:00');
  v_rstart text := coalesce(v_timing -> 'ramadanHours' ->> 'start', '10:00');
  v_rend text := coalesce(v_timing -> 'ramadanHours' ->> 'end', '15:00');
  v_day date;
  v_last date;
  v_total int := 0;
  v_guard int := 0;
  v_r record;
  v_s timestamptz;
  v_e timestamptz;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to <= p_from THEN
    RETURN 0;
  END IF;
  v_day := (p_from AT TIME ZONE p_tz)::date;
  v_last := (p_to AT TIME ZONE p_tz)::date;
  WHILE v_day <= v_last AND v_guard < 400 LOOP
    IF ops.is_working_day(v_day, p_country) THEN
      SELECT h."hoursStart" AS hs, h."hoursEnd" AS he INTO v_r
        FROM ops.holiday h
       WHERE h.country = p_country AND h.date = v_day AND h.kind = 'ramadan'
       LIMIT 1;
      IF FOUND THEN
        v_s := (v_day + coalesce(v_r.hs, v_rstart)::time) AT TIME ZONE p_tz;
        v_e := (v_day + coalesce(v_r.he, v_rend)::time) AT TIME ZONE p_tz;
      ELSE
        v_s := (v_day + v_start::time) AT TIME ZONE p_tz;
        v_e := (v_day + v_end::time) AT TIME ZONE p_tz;
      END IF;
      IF least(v_e, p_to) > greatest(v_s, p_from) THEN
        v_total := v_total + floor(extract(epoch FROM (least(v_e, p_to) - greatest(v_s, p_from))) / 60)::int;
      END IF;
    END IF;
    v_day := v_day + 1;
    v_guard := v_guard + 1;
  END LOOP;
  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION ops.is_working_day(date, char) FROM PUBLIC;
REVOKE ALL ON FUNCTION ops.add_working_days(timestamptz, int, char, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION ops.working_minutes_between(timestamptz, timestamptz, char, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops.is_working_day(date, char) TO ops_app;
GRANT EXECUTE ON FUNCTION ops.add_working_days(timestamptz, int, char, text) TO ops_app;
GRANT EXECUTE ON FUNCTION ops.working_minutes_between(timestamptz, timestamptz, char, text) TO ops_app;
