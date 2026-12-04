-- S32 (C31, no transaction: ALTER TYPE … ADD VALUE): a tender that closed without a submission; technical-query and
-- submission emails; tender as a record type. Apply first; no row uses a value until the deploy.
ALTER TYPE ops."TenderStatus" ADD VALUE IF NOT EXISTS 'missed';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'tender_query';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'tender_submission';
ALTER TYPE ops."RecordType" ADD VALUE IF NOT EXISTS 'tender';
