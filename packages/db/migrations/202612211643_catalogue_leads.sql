-- Catalogue download leads from /catalogues. A visitor gives name, email,
-- company and phone before a catalogue PDF opens. One row per accepted form;
-- honeypot and too-fast submissions are discarded before they reach the table.
--
-- Same shape as "datasheet_leads". "slug" is the catalogue (hose | fittings).
-- No foreign keys: a lead outlives the edition it asked for. "ipHash" is
-- SHA-256 of the client IP, never the address, and is what the per-network
-- rate limit counts. Reuses the "CallbackLeadStatus" enum for the desk.
--
-- Additive: the deployed code reads none of it, so this is safe to apply
-- before the code ships. RLS on, no policies: server-side access only.

CREATE TABLE IF NOT EXISTS "catalogue_leads" (
  "id"           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "slug"         TEXT NOT NULL,
  "name"         TEXT NOT NULL,
  "email"        TEXT NOT NULL,
  "company"      TEXT NOT NULL,
  "phoneE164"    TEXT NOT NULL,
  "phoneCountry" TEXT NOT NULL,
  "pageUrl"      TEXT,
  "referrer"     TEXT,
  "utmSource"    TEXT,
  "utmMedium"    TEXT,
  "utmCampaign"  TEXT,
  "utmTerm"      TEXT,
  "utmContent"   TEXT,
  "ipHash"       TEXT,
  "userAgent"    TEXT,
  "status"       "CallbackLeadStatus" NOT NULL DEFAULT 'new',
  "notes"        TEXT
);

CREATE INDEX IF NOT EXISTS "catalogue_leads_createdAt_idx" ON "catalogue_leads" ("createdAt");
CREATE INDEX IF NOT EXISTS "catalogue_leads_email_idx" ON "catalogue_leads" ("email");
CREATE INDEX IF NOT EXISTS "catalogue_leads_ipHash_createdAt_idx" ON "catalogue_leads" ("ipHash", "createdAt");

ALTER TABLE "catalogue_leads" ENABLE ROW LEVEL SECURITY;
