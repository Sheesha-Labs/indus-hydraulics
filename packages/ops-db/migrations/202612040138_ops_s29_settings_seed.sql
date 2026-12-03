-- S29 (boards 59 and 166): parts defaults, awaiting sign-off (KB; open item P14 for the threshold).
--   parts.catalogue_suggest  a part asked 5 times by 3 clients in 6 months, not on the website, is suggested
--   catalogue.match          a catalogue candidate at 80% or more is proposed as matched; below it is "to check"

BEGIN;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('parts.catalogue_suggest', '{"minAsks":5,"minClients":3,"windowMonths":6}', 0, true, 'awaiting', now()),
  ('catalogue.match', '{"thresholdPct":80}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
