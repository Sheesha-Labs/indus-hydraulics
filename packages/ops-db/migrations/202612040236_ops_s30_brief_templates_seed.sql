-- S30-T04 (board 179): the morning brief and the evening summary, as email_template rows (awaiting sign-off).
-- The body holds the block headings and the footer, one "name: text" line each; code fills only counts, refs
-- and fixed kind labels (no names, no amounts).

BEGIN;

INSERT INTO "ops"."email_template"
  ("key", "label", "mailboxRole", "subjectTemplate", "bodyTemplate", "variables", "signoffStatus", "updatedAt")
VALUES
  ('morning_brief', 'System · morning brief', NULL,
   '{weekday} brief · {needs_phrase}',
   E'needs_you: Needs you\ncame_in: Came in\ndone_for_you: Done for you\nlate: Late or at risk\nempty: Nothing here.\nopen_all: Open Today\nfooter: Sent {brief_time} working days · Change in Settings → Notifications',
   ARRAY['weekday', 'needs_phrase', 'brief_time'],
   'awaiting', now()),
  ('evening_summary', 'System · evening summary', NULL,
   '{weekday} summary · {needs_phrase}',
   E'needs_you: Still needs you\ncame_in: Came in today\ndone_for_you: Done for you today\nlate: Late or at risk\nempty: Nothing here.\nopen_all: Open Today\nfooter: Sent 18:30 working days · Change in Settings → Notifications',
   ARRAY['weekday', 'needs_phrase'],
   'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
