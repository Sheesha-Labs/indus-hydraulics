-- S26 (C31, no transaction: ADD VALUE ships ahead of the code that uses it). Apply first, alone.
--   DocumentKind  client_document_pack (board 44: the client pack, one PDF)
--   OutboundKind  client_documents (the pack to the client from sales@), forwarder_document_request (AWB/BL copies)
ALTER TYPE ops."DocumentKind" ADD VALUE IF NOT EXISTS 'client_document_pack';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'client_documents';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'forwarder_document_request';
