-- S34-T06: when the client-document link secret was last rotated (the key rotation runbook records it), so Settings
-- can say how many live links still verify only with the previous secret and when it is safe to drop. Not a
-- default needing sign-off. Idempotent.
INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES ('security.doc_token_rotated_at', '{"at":null}', 0, true, 'not_required', now())
ON CONFLICT ("key") DO NOTHING;
