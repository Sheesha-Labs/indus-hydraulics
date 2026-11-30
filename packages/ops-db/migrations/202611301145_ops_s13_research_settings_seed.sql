-- Indus Operations · S13 · settings defaults for supplier research (open item P08, all awaiting sign-off)
--
--   research.regions          the order a sweep works through regions (board 123).
--   research.limits           server-tool uses per request (8 searches, 4 fetches: the dynamic filter spends them fast), turns per sweep, candidates per sweep, contact pages fetched,
--                             days a signature's results are reused, the smallest sweep sub-cap and the fetch user agent.
--   research.priority_rules   the A/B/C text shown on board 124 (the thresholds themselves are code: candidate-priority).
--   research.risk_wording     the sentence shown for each risk flag (board 124).
--   research.grey_market      brands whose unauthorised sellers are flagged; empty until the Owner lists them.
--
-- The cap itself is research.cap (S03: USD 5 per enquiry, USD 3 more). ON CONFLICT DO NOTHING keeps any value the
-- Owner has changed.

BEGIN;

INSERT INTO "ops"."settings_entry" ("key", "value", "version", "ownerOnly", "signoffStatus", "updatedAt")
VALUES
  ('research.regions', '{"order":["uae","gcc","india","oem_authorised","china"]}', 0, true, 'awaiting', now()),
  ('research.limits',
   '{"webSearchUses":8,"webFetchUses":4,"maxTurnsPerSweep":6,"maxCandidatesPerSweep":10,"contactPageCap":4,"cacheDays":180,"minSweepUsd":0.3,"userAgent":"IndusOperations/1.0"}',
   0, true, 'awaiting', now()),
  ('research.priority_rules',
   '{"a":"The exact part or its listed range on their own site, a verified contact, and they make it, are authorised for it, or hold it in local stock.","b":"A plausible range and a verified contact, but no exact evidence of the part, or one low-risk flag.","c":"Any high-risk flag, a marketplace store only, or no verified contact."}',
   0, true, 'awaiting', now()),
  ('research.risk_wording',
   '{"marketplace_only":"Marketplace store only · no website of its own","grey_market":"Sells a brand it is not authorised for","certificate_mismatch":"Site certificate doesn’t match domain · issued to a different company","oem_claim_unverified":"Claims OEM authorisation, not on the OEM’s locator","copied_spec":"Spec sheet copied from another maker · same drawing, logo removed"}',
   0, true, 'awaiting', now()),
  ('research.grey_market', '{"brands":[]}', 0, true, 'awaiting', now())
ON CONFLICT ("key") DO NOTHING;

COMMIT;
