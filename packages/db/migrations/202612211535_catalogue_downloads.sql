-- Catalogue download clicks. /catalogues/{slug}/download logs one row, then
-- redirects to the PDF. "ref" is the recipient code an outreach email carries
-- (?ref=AF-012), so a click can be matched to the send-list row; the UTM
-- columns are the campaign tags on the same link.
--
-- "ipHash" is SHA-256 of the client IP, never the address. "userAgent" is kept
-- because mail scanners and link prefetchers click too, and need filtering out
-- before the numbers mean anything. Written after the redirect and best
-- effort: a failed insert never blocks a download.
--
-- Additive: the deployed code reads none of it, so this is safe to apply
-- before the code ships. RLS on, no policies: server-side access only.

CREATE TABLE IF NOT EXISTS "catalogue_downloads" (
  "id"          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "slug"        TEXT NOT NULL,
  "ref"         TEXT,
  "utmSource"   TEXT,
  "utmMedium"   TEXT,
  "utmCampaign" TEXT,
  "utmContent"  TEXT,
  "referrer"    TEXT,
  "ipHash"      TEXT,
  "userAgent"   TEXT
);

CREATE INDEX IF NOT EXISTS "catalogue_downloads_createdAt_idx" ON "catalogue_downloads" ("createdAt");
CREATE INDEX IF NOT EXISTS "catalogue_downloads_slug_createdAt_idx" ON "catalogue_downloads" ("slug", "createdAt");
CREATE INDEX IF NOT EXISTS "catalogue_downloads_ref_idx" ON "catalogue_downloads" ("ref");

ALTER TABLE "catalogue_downloads" ENABLE ROW LEVEL SECURITY;
