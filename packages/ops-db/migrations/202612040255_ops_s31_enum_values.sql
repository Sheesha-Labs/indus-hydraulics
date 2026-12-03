-- S31 (C31, no transaction: ALTER TYPE … ADD VALUE): claims become searchable; command-bar answers are their own AI
-- purpose (answer_question); link, move and merge operations
-- become a record type for the activity trail. Apply first; no row uses a value until the deploy.
ALTER TYPE ops."SearchKind" ADD VALUE IF NOT EXISTS 'claim';
ALTER TYPE ops."RecordType" ADD VALUE IF NOT EXISTS 'record_operation';
ALTER TYPE ops."AiPurpose" ADD VALUE IF NOT EXISTS 'answer_question';
