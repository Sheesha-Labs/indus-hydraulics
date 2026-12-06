-- Datasheet leads from the product page. A visitor gives name, email,
-- company and phone before a datasheet opens (or, where the product has no
-- datasheet yet, to ask for one). One row per accepted form; honeypot and
-- too-fast submissions are discarded before they reach the table.
--
-- "documentId" is the datasheet that was opened, NULL for a request. No
-- foreign keys: a lead outlives the listing it was about, so "sku" and the
-- product title are kept as text. "ipHash" is SHA-256 of the client IP, never
-- the address, and is what the per-network rate limit counts.
--
-- Additive: the deployed code reads none of it, so this is safe to apply
-- before the code ships. Reuses the "CallbackLeadStatus" enum for the desk.

CREATE TABLE IF NOT EXISTS "datasheet_leads" (
  "id"           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "name"         TEXT NOT NULL,
  "email"        TEXT NOT NULL,
  "company"      TEXT NOT NULL,
  "phoneE164"    TEXT NOT NULL,
  "phoneCountry" TEXT NOT NULL,
  "productId"    TEXT,
  "sku"          TEXT NOT NULL,
  "productTitle" TEXT,
  "documentId"   TEXT,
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

CREATE INDEX IF NOT EXISTS "datasheet_leads_createdAt_idx" ON "datasheet_leads" ("createdAt");
CREATE INDEX IF NOT EXISTS "datasheet_leads_email_idx" ON "datasheet_leads" ("email");
CREATE INDEX IF NOT EXISTS "datasheet_leads_ipHash_createdAt_idx" ON "datasheet_leads" ("ipHash", "createdAt");

-- Server-side access only (Prisma as the table owner). No policies: the
-- anon and authenticated roles see nothing.
ALTER TABLE "datasheet_leads" ENABLE ROW LEVEL SECURITY;
