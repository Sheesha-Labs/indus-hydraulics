-- Indus Operations · S35-T03 · board 226 guided tips as help content (content in the database)
--
--   help_article kind tip, slug tip.<key>: the five first-day tips (packages/ops-core/src/ui/tip-keys.ts).
--   `**word**` draws a control name bold; {undo_minutes} is filled from the `undo` setting when shown.
--   Seeded rows await the Owner's sign-off (ADR-28). ON CONFLICT DO NOTHING keeps every console edit.

BEGIN;

INSERT INTO "ops"."help_article" ("slug", "section", "title", "body", "kind", "pageKeys", "position", "signoffStatus", "published", "updatedAt") VALUES
  ('tip.proposal_card', 'tips', 'Proposal card', 'This is a proposal. **Approve** sends it; **Edit** lets you change it first.', 'tip', ARRAY['review'], 0, 'awaiting', true, now()),
  ('tip.why_link', 'tips', 'Why link', '**Why?** shows where the Assistant got this: the emails, quotes and pages it used.', 'tip', ARRAY['enquiries/[ref]/compare'], 1, 'awaiting', true, now()),
  ('tip.undo_toast', 'tips', 'Undo toast', '**Undo** works for {undo_minutes} minutes. After that, the Assistant can send a correction instead.', 'tip', ARRAY['review'], 2, 'awaiting', true, now()),
  ('tip.autopilot_level', 'tips', 'Autopilot level', 'This is how much the Assistant may do on its own. Change it any time in **Autopilot**.', 'tip', ARRAY['assistant/autopilot'], 3, 'awaiting', true, now()),
  ('tip.confidence_chip', 'tips', 'Confidence chip', '**Sure** means every value was found in the supplier’s document. **Unsure** asks you to check.', 'tip', ARRAY['review/quotes/[ref]'], 4, 'awaiting', true, now())
ON CONFLICT ("slug") DO NOTHING;

COMMIT;
