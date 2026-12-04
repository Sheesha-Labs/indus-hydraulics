-- S31-T01 (board 208, ADR-20): the search index holds every form a person types for every record.
--   ops.search_norm(text)              letters and digits only, upper case (client PO, supplier quote, part keys)
--   ops.refresh_search_document        every kind, refs stored UPPER CASE with all typed forms (mirrored exactly
--                                      by ops-core refsFor; a test compares the two); claims added; a merged or
--                                      archived record leaves the index
--   GIN (refs)                         exact lookup of a typed reference (refs && ARRAY[forms])
--   triggers                           claim (insert/update), part_alias (→ its part), AFTER DELETE on every kind
--   ops.reindex_search_documents       batched backfill (≤ 500 a call), run by ops.search.reindex on request only
--
-- Bodies NEVER carry margins, landed costs, gross profit or bank details: only titles, descriptions and summaries
-- a Helper may read. `sensitive` stays false for every kind indexed here.

BEGIN;

CREATE OR REPLACE FUNCTION ops.search_norm(p text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT nullif(regexp_replace(upper(coalesce(p, '')), '[^A-Z0-9]', '', 'g'), '') $$;

CREATE OR REPLACE FUNCTION ops.refresh_search_document(p_kind ops."SearchKind", p_id uuid) RETURNS void
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = ops AS
$$
DECLARE
  v_enquiry uuid;
  v_refs text[];
  v_title text;
  v_body text;
  v_parts text[];
  v_at timestamptz;
  v_gone boolean := false;
BEGIN
  CASE p_kind
    WHEN 'enquiry' THEN
      SELECT e."id",
             ARRAY[upper(e."ref"), substring(upper(e."ref") from '^ENQ-(.+)$'), upper(e."clientRef"),
                   ops.search_norm(e."clientRef")],
             e."title", NULL, NULL, e."receivedAt", e."mergedIntoId" IS NOT NULL
        INTO v_enquiry, v_refs, v_title, v_body, v_parts, v_at, v_gone
        FROM ops.enquiry e WHERE e."id" = p_id;
    WHEN 'quotation' THEN
      SELECT q."enquiryId",
             ARRAY[upper(q."number"), 'INDUS/Q' || q."baseNumber", 'Q' || q."baseNumber", q."baseNumber"::text]
               || CASE WHEN q."revision" > 1 AND q."baseNumber" IS NOT NULL THEN
                    ARRAY['INDUS/Q' || q."baseNumber" || '-R' || q."revision",
                          'Q' || q."baseNumber" || '-R' || q."revision",
                          q."baseNumber" || '-R' || q."revision"]
                  ELSE ARRAY[]::text[] END
               || ARRAY[upper(q."clientRef"), ops.search_norm(q."clientRef")],
             coalesce(q."number", 'Draft quotation'), q."notes", NULL, coalesce(q."sentAt", q."createdAt"), false
        INTO v_enquiry, v_refs, v_title, v_body, v_parts, v_at, v_gone
        FROM ops.quotation q WHERE q."id" = p_id;
    WHEN 'supplier_rfq' THEN
      SELECT r."enquiryId",
             ARRAY[upper(r."ref"), regexp_replace(upper(r."ref"), '^IH-', ''), regexp_replace(upper(r."ref"), '^IH-RFQ-', '')],
             'Supplier RFQ ' || r."ref", NULL, NULL, r."createdAt", false
        INTO v_enquiry, v_refs, v_title, v_body, v_parts, v_at, v_gone
        FROM ops.supplier_rfq r WHERE r."id" = p_id;
    WHEN 'supplier_quote' THEN
      SELECT sq."enquiryId", ARRAY[upper(sq."supplierRef"), ops.search_norm(sq."supplierRef")],
             'Supplier quote ' || coalesce(sq."supplierRef", '') || ' · ' || coalesce(c."name", ''),
             sq."summaryEn", NULL, sq."receivedAt", false
        INTO v_enquiry, v_refs, v_title, v_body, v_parts, v_at, v_gone
        FROM ops.supplier_quote sq LEFT JOIN ops.company c ON c."id" = sq."supplierId"
       WHERE sq."id" = p_id;
    WHEN 'order' THEN
      SELECT o."enquiryId", ARRAY[upper(o."ref"), upper(o."clientPoNumber"), ops.search_norm(o."clientPoNumber")],
             'Order ' || o."ref", NULL, NULL, o."createdAt", false
        INTO v_enquiry, v_refs, v_title, v_body, v_parts, v_at, v_gone
        FROM ops."order" o WHERE o."id" = p_id;
    WHEN 'supplier_po' THEN
      SELECT o."enquiryId",
             ARRAY[upper(po."number"), regexp_replace(upper(po."number"), '^INDUS/', ''),
                   regexp_replace(upper(po."number"), '^INDUS/PO', '')],
             'Supplier PO ' || coalesce(po."number", 'draft') || ' · ' || coalesce(c."name", ''),
             NULL, NULL, coalesce(po."sentAt", po."createdAt"), false
        INTO v_enquiry, v_refs, v_title, v_body, v_parts, v_at, v_gone
        FROM ops.supplier_po po
        JOIN ops."order" o ON o."id" = po."orderId"
        LEFT JOIN ops.company c ON c."id" = po."supplierId"
       WHERE po."id" = p_id;
    WHEN 'claim' THEN
      SELECT o."enquiryId", ARRAY[upper(cl."number")], 'Claim ' || coalesce(cl."number", 'draft') || ' · ' || o."ref",
             NULL, NULL, cl."createdAt", false
        INTO v_enquiry, v_refs, v_title, v_body, v_parts, v_at, v_gone
        FROM ops.claim cl JOIN ops."order" o ON o."id" = cl."orderId"
       WHERE cl."id" = p_id;
    WHEN 'company' THEN
      SELECT NULL::uuid,
             (SELECT array_agg(upper(d)) FROM unnest(coalesce(c."domains", ARRAY[]::text[]) || ARRAY[c."primaryDomain"]) d)
               || ARRAY[upper(c."name")]
               || (SELECT coalesce(array_agg(upper(a)), ARRAY[]::text[]) FROM unnest(c."aliases") a),
             c."name", concat_ws(' ', c."legalName", ops.immutable_array_to_string(c."aliases", ' ')),
             NULL, c."createdAt", c."mergedIntoId" IS NOT NULL OR c."archivedAt" IS NOT NULL
        INTO v_enquiry, v_refs, v_title, v_body, v_parts, v_at, v_gone
        FROM ops.company c WHERE c."id" = p_id;
    WHEN 'contact' THEN
      SELECT NULL::uuid, ARRAY[upper(ct."email")], coalesce(ct."name", ct."email", 'Contact'),
             concat_ws(' ', ct."role", c."name"), NULL, ct."createdAt", ct."archivedAt" IS NOT NULL
        INTO v_enquiry, v_refs, v_title, v_body, v_parts, v_at, v_gone
        FROM ops.contact ct LEFT JOIN ops.company c ON c."id" = ct."companyId"
       WHERE ct."id" = p_id;
    WHEN 'part' THEN
      SELECT p."firstAskedEnquiryId",
             ARRAY[upper(p."partNo"), p."partNoNorm"]
               || (SELECT coalesce(array_agg(upper(a."text") ORDER BY a."text" COLLATE "C"), ARRAY[]::text[])
                     FROM ops.part_alias a WHERE a."partId" = p."id"),
             concat_ws(' ', p."partNo", nullif(p."brand", '')),
             p."description",
             ARRAY[p."partNoNorm"]
               || (SELECT coalesce(array_agg(a."norm" ORDER BY a."norm" COLLATE "C"), ARRAY[]::text[])
                     FROM ops.part_alias a WHERE a."partId" = p."id"),
             p."createdAt", p."mergedIntoId" IS NOT NULL OR p."archivedAt" IS NOT NULL
        INTO v_enquiry, v_refs, v_title, v_body, v_parts, v_at, v_gone
        FROM ops.part p WHERE p."id" = p_id;
    WHEN 'tender' THEN
      SELECT t."enquiryId", ARRAY[upper(t."tenderRef"), ops.search_norm(t."tenderRef"), upper(t."awardPoRef")],
             'Tender ' || t."tenderRef", t."buyerName", NULL, t."closingAt", false
        INTO v_enquiry, v_refs, v_title, v_body, v_parts, v_at, v_gone
        FROM ops.tender t WHERE t."id" = p_id;
    WHEN 'document' THEN
      SELECT d."enquiryId",
             ARRAY[upper(d."number"), regexp_replace(upper(d."number"), '^INDUS/', ''),
                   regexp_replace(upper(d."number"), '^INDUS/[A-Z]{2,3}', '')],
             replace(d."kind"::text, '_', ' ') || coalesce(' ' || d."number", ''),
             NULL, NULL, coalesce(d."issuedAt", d."createdAt"), false
        INTO v_enquiry, v_refs, v_title, v_body, v_parts, v_at, v_gone
        FROM ops.document d WHERE d."id" = p_id;
    ELSE
      RAISE EXCEPTION 'refresh_search_document: % is not indexed here', p_kind;
  END CASE;

  IF v_title IS NULL OR v_gone THEN
    DELETE FROM ops.search_document s WHERE s."kind" = p_kind AND s."recordId" = p_id;
    RETURN;
  END IF;

  -- Drop NULLs, empties and duplicates, keeping the first spelling's place.
  SELECT coalesce(array_agg(r ORDER BY o), ARRAY[]::text[]) INTO v_refs
    FROM (SELECT DISTINCT ON (r) r, o FROM unnest(v_refs) WITH ORDINALITY AS u(r, o)
           WHERE r IS NOT NULL AND r <> '' ORDER BY r, o) d;
  SELECT coalesce(array_agg(r ORDER BY o), ARRAY[]::text[]) INTO v_parts
    FROM (SELECT DISTINCT ON (r) r, o FROM unnest(v_parts) WITH ORDINALITY AS u(r, o)
           WHERE r IS NOT NULL AND r <> '' ORDER BY r, o) d;
  INSERT INTO ops.search_document
    ("kind", "recordId", "enquiryId", "refs", "title", "body", "partNosNorm", "occurredAt", "updatedAt")
  VALUES (p_kind, p_id, v_enquiry, v_refs, v_title, v_body, v_parts, v_at, now())
  ON CONFLICT ("kind", "recordId") DO UPDATE
    SET "enquiryId" = EXCLUDED."enquiryId", "refs" = EXCLUDED."refs", "title" = EXCLUDED."title",
        "body" = EXCLUDED."body", "partNosNorm" = EXCLUDED."partNosNorm",
        "occurredAt" = EXCLUDED."occurredAt", "updatedAt" = now();
END;
$$;

-- A deleted record leaves the index.
CREATE OR REPLACE FUNCTION ops.search_document_forget() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = ops AS
$$
BEGIN
  DELETE FROM ops.search_document s WHERE s."kind" = TG_ARGV[0]::ops."SearchKind" AND s."recordId" = OLD."id";
  RETURN NULL;
END;
$$;

-- A part alias changes its part's refs.
CREATE OR REPLACE FUNCTION ops.search_document_part_alias() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER SET search_path = ops AS
$$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') THEN PERFORM ops.refresh_search_document('part', NEW."partId"); END IF;
  IF TG_OP IN ('DELETE', 'UPDATE') AND (TG_OP = 'DELETE' OR OLD."partId" <> NEW."partId") THEN
    PERFORM ops.refresh_search_document('part', OLD."partId");
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS claim_search_document ON ops.claim;
CREATE TRIGGER claim_search_document AFTER INSERT OR UPDATE ON ops.claim
  FOR EACH ROW EXECUTE FUNCTION ops.search_document_sync('claim');
DROP TRIGGER IF EXISTS part_alias_search_document ON ops.part_alias;
CREATE TRIGGER part_alias_search_document AFTER INSERT OR UPDATE OR DELETE ON ops.part_alias
  FOR EACH ROW EXECUTE FUNCTION ops.search_document_part_alias();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['enquiry', 'quotation', 'supplier_rfq', 'supplier_quote', 'order', 'supplier_po',
                           'claim', 'company', 'contact', 'part', 'tender', 'document'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON ops.%I', t || '_search_forget', t);
    EXECUTE format('CREATE TRIGGER %I AFTER DELETE ON ops.%I FOR EACH ROW EXECUTE FUNCTION ops.search_document_forget(%L)',
                   t || '_search_forget', t, t);
  END LOOP;
END $$;

-- Exact lookup of a typed reference (refs && ARRAY[forms]); the trigram indexes stay for partial typing.
CREATE INDEX IF NOT EXISTS search_document_refs_gin ON ops.search_document USING gin ("refs");
CREATE INDEX IF NOT EXISTS search_document_parts_gin ON ops.search_document USING gin ("partNosNorm");
CREATE INDEX IF NOT EXISTS "mail_message_mailboxId_receivedAt_idx" ON ops.mail_message ("mailboxId", "receivedAt");

-- Batched backfill: the next `p_limit` ids of one kind after `p_after`, refreshed; returns the last id (NULL when
-- done). The first call of a run (p_after NULL) also removes the kind's orphans.
CREATE OR REPLACE FUNCTION ops.reindex_search_documents(p_kind ops."SearchKind", p_after uuid, p_limit int DEFAULT 500)
  RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = ops AS
$$
DECLARE
  v_table text := CASE p_kind::text WHEN 'order' THEN 'order' ELSE p_kind::text END;
  v_id uuid;
  v_last uuid := NULL;
BEGIN
  IF p_kind::text IN ('mail_message', 'attachment') THEN RETURN NULL; END IF;
  -- The first batch also drops rows whose record no longer exists (deleted with triggers off).
  IF p_after IS NULL THEN
    EXECUTE format(
      'DELETE FROM ops.search_document s WHERE s.kind = $1 AND NOT EXISTS (SELECT 1 FROM ops.%I r WHERE r.id = s."recordId")',
      v_table) USING p_kind;
  END IF;
  FOR v_id IN EXECUTE format(
    'SELECT id FROM ops.%I WHERE ($1 IS NULL OR id > $1) ORDER BY id LIMIT $2', v_table)
    USING p_after, least(greatest(p_limit, 1), 500)
  LOOP
    PERFORM ops.refresh_search_document(p_kind, v_id);
    v_last := v_id;
  END LOOP;
  RETURN v_last;
END;
$$;

GRANT EXECUTE ON FUNCTION ops.search_norm(text) TO ops_app;
GRANT EXECUTE ON FUNCTION ops.reindex_search_documents(ops."SearchKind", uuid, int) TO ops_app;

COMMIT;
