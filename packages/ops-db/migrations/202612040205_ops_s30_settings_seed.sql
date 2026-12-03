-- S30 (boards 179-181, 56): notification and task defaults, awaiting sign-off (KB; open item P17).
--   notify      the brief at 07:30 on working days (UAE holidays skipped), no evening summary, quiet hours
--               22:00-07:00, weekends urgent only, high value from AED 100,000, the brief sent from the system sender
--   tasks.auto  which tasks the console makes by itself: supplier chases, call-backs, payment follow-ups

BEGIN;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('notify', '{"briefTime":"07:30","eveningSummary":false,"quietHoursStart":"22:00","quietHoursEnd":"07:00","weekendMode":"urgent_only","highValueAed":100000,"briefFrom":"system"}', 0, true, 'awaiting', now()),
  ('tasks.auto', '{"supplierChase":true,"callback":true,"paymentFollowUp":true}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
