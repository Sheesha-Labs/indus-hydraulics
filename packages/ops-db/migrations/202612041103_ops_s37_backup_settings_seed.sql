-- S37-T04 · backup policy (content, awaiting the Owner's sign-off): how long a copy of an object deleted at the
-- source stays in ops-backup, and how often a restore drill is due.
INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES ('backup.policy', '{"deletedObjectRetentionDays":35,"restoreDrillIntervalDays":90}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;
