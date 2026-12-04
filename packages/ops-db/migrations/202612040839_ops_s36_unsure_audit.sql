-- S36-T02 · board 221: which of the ten Unsure kinds an open Unsure action is, for the one pattern and its
-- inventory. Backfilled from the action key for open Unsure rows.
BEGIN;

ALTER TABLE ops.assistant_action ADD COLUMN IF NOT EXISTS "unsureKind" text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'assistant_action_unsure_kind_check') THEN
    ALTER TABLE ops.assistant_action ADD CONSTRAINT assistant_action_unsure_kind_check CHECK (
      "unsureKind" IS NULL OR "unsureKind" IN ('classification', 'reply_attribution', 'line_mapping', 'part_number',
        'price_ambiguity', 'client_identity', 'duplicate_enquiry', 'po_check', 'column_mapping', 'extraction_value')
    );
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS assistant_action_unsure_kind_idx ON ops.assistant_action ("unsureKind", "createdAt")
  WHERE confidence = 'unsure' AND state IN ('proposed', 'later');

UPDATE ops.assistant_action
   SET "unsureKind" = CASE "actionKey"
         WHEN 'classify_mail' THEN 'classification'
         WHEN 'link_mail' THEN 'reply_attribution'
         WHEN 'resolve_extracted_line' THEN 'part_number'
         WHEN 'create_enquiry' THEN 'duplicate_enquiry'
         ELSE 'extraction_value' END
 WHERE confidence = 'unsure' AND state IN ('proposed', 'later') AND "unsureKind" IS NULL;

COMMIT;
