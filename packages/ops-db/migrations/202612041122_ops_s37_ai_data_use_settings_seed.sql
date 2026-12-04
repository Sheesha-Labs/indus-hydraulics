-- S37-T05 · the zero-data-retention decision (KB decides; apps/ops/docs/ai-data-use.md). Seeded as "not adopted",
-- awaiting the Owner's sign-off in Settings › Data and privacy.
INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES ('ai.zero_data_retention', '{"adopted":false,"decidedAt":null,"note":"Standard commercial terms: no training, deleted within 30 days."}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;
