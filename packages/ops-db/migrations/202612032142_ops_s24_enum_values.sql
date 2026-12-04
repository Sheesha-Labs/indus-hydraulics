-- S24-T05 (board 71, C31, no transaction): OutboundKind + client_deviation_request ("Ask client to accept" a
-- supplier's deviation). No row uses it until the deploy with the regenerated client. Apply first, alone.
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'client_deviation_request';
