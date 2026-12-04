-- S34-T01 · new activity kinds for settings sign-off, data export, the retention purge and key rotation. No
-- transaction (ADD VALUE). Apply before 202612040558. Rows using these values are written only by S34 code.
ALTER TYPE ops."ActivityKind" ADD VALUE IF NOT EXISTS 'settings_signoff';
ALTER TYPE ops."ActivityKind" ADD VALUE IF NOT EXISTS 'data_export';
ALTER TYPE ops."ActivityKind" ADD VALUE IF NOT EXISTS 'retention_purge';
ALTER TYPE ops."ActivityKind" ADD VALUE IF NOT EXISTS 'key_rotation';
