-- S28 (C31, no transaction: ADD VALUE ships ahead of the code that uses it). Apply first, alone.
--   RecordType   order_exception
--   OutboundKind supplier_po_cancellation, supplier_refund_request, supplier_claim, insurer_claim,
--                client_order_change, supplier_invoice_query
ALTER TYPE ops."RecordType" ADD VALUE IF NOT EXISTS 'order_exception';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'supplier_po_cancellation';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'supplier_refund_request';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'supplier_claim';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'insurer_claim';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'client_order_change';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'supplier_invoice_query';
