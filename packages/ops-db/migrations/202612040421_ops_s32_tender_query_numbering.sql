-- S32-T03 · Technical queries: one TQ-nn series per tender.
--
-- tender_query is a parent-scoped sequence (scope = the tender id) whose pattern carries no scope, so TQ-01 is
-- issued once on every tender. issued_number was unique on (sequenceKey, formatted), which made the second
-- tender's TQ-01 fail. Uniqueness moves to (sequenceKey, scope, formatted): for every other sequence the scope is
-- either '' (global) or already written into the number (month, day, year, parent ENQ), so nothing else changes.
-- release_number(key, formatted) refuses a parent-scoped key, where the formatted number alone is ambiguous;
-- TQ numbers have no undo path and are never released.
--
-- allocate_number skipped a candidate whose formatted number existed in ANY scope, so the second tender started
-- at TQ-03; the check now stays inside the scope (unchanged for every other sequence, whose scope is '' or is
-- written into the number).
--
-- The series needs no evidence of earlier numbers (each tender starts at TQ-01), so it is seeded here.
-- Idempotent. Apply before the S32 deploy.

CREATE UNIQUE INDEX IF NOT EXISTS "issued_number_sequenceKey_scope_formatted_key"
  ON ops.issued_number ("sequenceKey", scope, formatted);
DROP INDEX IF EXISTS ops."issued_number_sequenceKey_formatted_key";

CREATE OR REPLACE FUNCTION ops.release_number(p_key text, p_formatted text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'ops', 'pg_catalog'
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM ops.number_sequence s WHERE s."key" = p_key AND s."scopeKind" = 'parent') THEN
    RAISE EXCEPTION 'release_number: % numbers repeat per parent and are not released', p_key;
  END IF;
  UPDATE ops.issued_number i
     SET "status" = 'released', "releasedAt" = now(), "recordType" = NULL, "recordId" = NULL
   WHERE i."sequenceKey" = p_key AND i."formatted" = p_formatted
     AND i."status" IN ('reserved', 'issued');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'release_number: % % is not reserved or issued', p_key, p_formatted;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION ops.allocate_number(p_key text, p_scope text DEFAULT ''::text, p_record_type ops."RecordType" DEFAULT NULL::ops."RecordType", p_record_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(value bigint, formatted text)
 LANGUAGE plpgsql
 SET search_path TO 'ops', 'pg_catalog'
AS $function$
#variable_conflict use_variable
DECLARE
  v_seq ops.number_sequence%ROWTYPE;
  v_scope text := coalesce(p_scope, '');
  v_status ops."IssuedNumberStatus" := CASE WHEN p_record_id IS NULL THEN 'reserved' ELSE 'issued' END;
  v_next bigint;
  v_candidate bigint;
  v_formatted text;
  v_released ops.issued_number%ROWTYPE;
  v_guard int := 0;
BEGIN
  SELECT * INTO v_seq FROM ops.number_sequence s WHERE s."key" = p_key;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown number sequence %', p_key;
  END IF;
  IF v_seq."seededAt" IS NULL THEN
    RAISE EXCEPTION 'sequence % not seeded; complete Settings › Numbering', p_key;
  END IF;

  -- Validates the scope against the family (raises on a bad one) before anything is written.
  PERFORM ops.format_number(v_seq."pattern", 0, v_scope, v_seq."scopeKind", v_seq."padTo");

  -- Scoped families (per month, per day, per parent) start at 1 the first time a scope is used.
  INSERT INTO ops.number_counter ("sequenceKey", "scope", "nextValue", "updatedAt")
  VALUES (p_key, v_scope, 1, now())
  ON CONFLICT ("sequenceKey", "scope") DO NOTHING;

  SELECT c."nextValue" INTO v_next
    FROM ops.number_counter c
   WHERE c."sequenceKey" = p_key AND c."scope" = v_scope
     FOR UPDATE;

  -- An undone send gave its number back: reuse the lowest one, so the series has no gap.
  SELECT * INTO v_released
    FROM ops.issued_number i
   WHERE i."sequenceKey" = p_key AND i."scope" = v_scope AND i."status" = 'released'
   ORDER BY i."value"
   LIMIT 1
     FOR UPDATE;
  IF FOUND THEN
    UPDATE ops.issued_number i
       SET "status" = v_status, "recordType" = p_record_type, "recordId" = p_record_id,
           "issuedAt" = now(), "releasedAt" = NULL
     WHERE i."id" = v_released."id";
    value := v_released."value";
    formatted := v_released."formatted";
    RETURN NEXT;
    RETURN;
  END IF;

  v_candidate := v_next;
  LOOP
    v_guard := v_guard + 1;
    IF v_guard > 10000 THEN
      RAISE EXCEPTION 'allocate_number(%): no free number in 10000 candidates from %', p_key, v_next;
    END IF;
    v_formatted := ops.format_number(v_seq."pattern", v_candidate, v_scope, v_seq."scopeKind", v_seq."padTo");

    IF EXISTS (
      SELECT 1 FROM ops.issued_number i
       WHERE i."sequenceKey" = p_key
         AND i."scope" = v_scope
         AND (i."formatted" = v_formatted OR i."value" = v_candidate)
    ) THEN
      v_candidate := v_candidate + 1;
      CONTINUE;
    END IF;

    IF EXISTS (
         SELECT 1 FROM ops.external_number_observation o
          WHERE o."sequenceKey" = p_key AND o."formatted" = v_formatted
       )
       OR (p_key = 'quotation' AND v_candidate <= 2147483647
           AND ops.legacy_quote_number_exists(v_candidate::int))
       OR (p_key = 'enquiry' AND ops.legacy_enquiry_ref_exists(v_formatted))
    THEN
      -- Seen outside Ops: record the skip as void so the gap audit can explain it (board 134).
      INSERT INTO ops.issued_number ("sequenceKey", "scope", "value", "formatted", "status", "issuedAt")
      VALUES (p_key, v_scope, v_candidate, v_formatted, 'void', now())
      ON CONFLICT DO NOTHING;
      v_candidate := v_candidate + 1;
      CONTINUE;
    END IF;

    EXIT;
  END LOOP;

  INSERT INTO ops.issued_number ("sequenceKey", "scope", "value", "formatted", "status", "recordType", "recordId", "issuedAt")
  VALUES (p_key, v_scope, v_candidate, v_formatted, v_status, p_record_type, p_record_id, now());

  UPDATE ops.number_counter c
     SET "nextValue" = v_candidate + 1, "updatedAt" = now()
   WHERE c."sequenceKey" = p_key AND c."scope" = v_scope;

  value := v_candidate;
  formatted := v_formatted;
  RETURN NEXT;
END;
$function$;

UPDATE ops.number_sequence
   SET "seededAt" = now(),
       "seedEvidence" = '{"note": "Per-tender series: every tender starts at TQ-01."}'::jsonb,
       "continuityStatus" = 'not_checked'
 WHERE "key" = 'tender_query' AND "seededAt" IS NULL;
