-- Indus Operations · S20-T01 / T02b (C31) · enum values, no transaction.
--
-- SyncStatus   + dry_run         a Zoho push built and validated but not sent (zoho.push_mode = dry_run until S21)
-- ImportSource + uploaded_files  folders of old quotation PDFs and trackers dropped on board 116
--
-- ALTER TYPE … ADD VALUE cannot run inside a transaction block and a new value cannot be used in the same
-- transaction that adds it. Ships alone and ahead of code: no row uses either value until the deploy with the
-- regenerated client is live. Apply first.
ALTER TYPE ops."SyncStatus" ADD VALUE IF NOT EXISTS 'dry_run';
ALTER TYPE ops."ImportSource" ADD VALUE IF NOT EXISTS 'uploaded_files';
