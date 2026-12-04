-- S22-T03/T04 (C31, no transaction: ALTER TYPE … ADD VALUE): PO check decisions owner_decision (sent to Review as a
-- judgement call) and ours_applies (our warranty applies where the PO is silent); PO check field warranty; outbound
-- kinds supplier_not_chosen (the note to suppliers not chosen) and client_po_query (one question on a PO before we
-- confirm it). No row uses them until the deploy with the regenerated client. Apply first.

ALTER TYPE ops."PoCheckDecision" ADD VALUE IF NOT EXISTS 'owner_decision';
ALTER TYPE ops."PoCheckDecision" ADD VALUE IF NOT EXISTS 'ours_applies';
ALTER TYPE ops."PoCheckField" ADD VALUE IF NOT EXISTS 'warranty';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'supplier_not_chosen';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'client_po_query';
