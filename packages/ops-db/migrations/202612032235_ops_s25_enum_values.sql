-- S25 (boards 42, 43, 72; C31, no transaction): OutboundKind + client_tpi_notice (the client's third-party inspector
-- told of a hold), forwarder_booking, client_split_consent. No row uses them until the deploy with the regenerated
-- client. Apply first, alone.
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'client_tpi_notice';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'forwarder_booking';
ALTER TYPE ops."OutboundKind" ADD VALUE IF NOT EXISTS 'client_split_consent';
