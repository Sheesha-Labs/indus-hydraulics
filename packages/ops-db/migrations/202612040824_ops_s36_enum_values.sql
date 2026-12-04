-- S36-T01 · the system states (boards 220–223) raise their own notifications, and an integration can be
-- degraded (Zoho rate-limiting, short of failing). No transaction (ADD VALUE). Apply first; no code writes these
-- values before this sprint deploys (C31).
ALTER TYPE ops."NotificationEvent" ADD VALUE IF NOT EXISTS 'ai_provider_unavailable';
ALTER TYPE ops."NotificationEvent" ADD VALUE IF NOT EXISTS 'zoho_sync_failing';
ALTER TYPE ops."NotificationEvent" ADD VALUE IF NOT EXISTS 'fx_stale';
ALTER TYPE ops."NotificationEvent" ADD VALUE IF NOT EXISTS 'send_needs_decision';
ALTER TYPE ops."NotificationEvent" ADD VALUE IF NOT EXISTS 'job_finished';
ALTER TYPE ops."IntegrationStatus" ADD VALUE IF NOT EXISTS 'degraded';
-- The AI circuit breaker's probe call is recorded in ai_call with its own purpose (a system key).
ALTER TYPE ops."AiPurpose" ADD VALUE IF NOT EXISTS 'health_probe';
