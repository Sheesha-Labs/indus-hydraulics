-- Indus Operations · S18 · client document links (ADR-16, C20, C27, C39; boards 228–232)
--
-- share_link                 lid (the random link id the signed token carries; tokenHash stays sha256(lid), so a
--                            lookup never needs the token and "Copy link" can re-sign after a secret rotation),
--                            status (active / regenerated / replaced / withdrawn), documentKind, replacedByDocumentId,
--                            withdrawn by/at/reason (all or none), open and download counts, lastOpenedAt;
--                            index (status, expiresAt)
-- share_link_event           uaFamily and deviceLabel ("Chrome on Windows"): never a raw IP or a full user agent;
--                            append-only stays enforced (ops_app has no UPDATE or DELETE on it)
-- client_portal_submission   contactRole, poFileId, documentId (the client PO or payment advice document it made),
--                            ipHash (the daily keyed hash), poToFollow
-- order                      clientStatusNote and its time: the order status page's "Latest" line, written by KB
--
-- share_link has no rows in production before this sprint (nothing created links), so lid can be NOT NULL at once;
-- the guard below refuses to run if that is ever untrue. Idempotent.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'ops' AND t.typname = 'ShareLinkStatus'
  ) THEN
    CREATE TYPE ops."ShareLinkStatus" AS ENUM ('active', 'regenerated', 'replaced', 'withdrawn');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'ops' AND table_name = 'share_link' AND column_name = 'lid'
  ) AND EXISTS (SELECT 1 FROM ops.share_link) THEN
    RAISE EXCEPTION 'ops.share_link has rows: backfill lid before adding it NOT NULL';
  END IF;
END $$;

ALTER TABLE ops.share_link
  ADD COLUMN IF NOT EXISTS "lid" text NOT NULL,
  ADD COLUMN IF NOT EXISTS "status" ops."ShareLinkStatus" NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS "documentKind" ops."DocumentKind",
  ADD COLUMN IF NOT EXISTS "replacedByDocumentId" uuid REFERENCES ops.document ("id"),
  ADD COLUMN IF NOT EXISTS "withdrawnAt" timestamptz(3),
  ADD COLUMN IF NOT EXISTS "withdrawnById" uuid REFERENCES ops."user" ("id"),
  ADD COLUMN IF NOT EXISTS "withdrawnReason" text,
  ADD COLUMN IF NOT EXISTS "openCount" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "downloadCount" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lastOpenedAt" timestamptz(3);

CREATE UNIQUE INDEX IF NOT EXISTS "share_link_lid_key" ON ops.share_link ("lid");
CREATE INDEX IF NOT EXISTS "share_link_status_expiresAt_idx" ON ops.share_link ("status", "expiresAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'share_link_lid_shape') THEN
    ALTER TABLE ops.share_link
      ADD CONSTRAINT share_link_lid_shape CHECK ("lid" ~ '^[A-Za-z0-9_-]{16,64}$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'share_link_prefix') THEN
    ALTER TABLE ops.share_link
      ADD CONSTRAINT share_link_prefix CHECK ("pathPrefix" IN ('/q', '/d', '/s'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'share_link_subject') THEN
    ALTER TABLE ops.share_link
      ADD CONSTRAINT share_link_subject CHECK (("documentId" IS NULL) <> ("orderId" IS NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'share_link_withdrawn_all_or_none') THEN
    ALTER TABLE ops.share_link
      ADD CONSTRAINT share_link_withdrawn_all_or_none CHECK (
        ("status" = 'withdrawn') = ("withdrawnAt" IS NOT NULL)
        AND ("withdrawnAt" IS NULL OR "withdrawnReason" IS NOT NULL)
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'share_link_replaced_has_target') THEN
    ALTER TABLE ops.share_link
      ADD CONSTRAINT share_link_replaced_has_target CHECK (
        "status" <> 'replaced' OR "replacedByDocumentId" IS NOT NULL
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'share_link_counts_nonneg') THEN
    ALTER TABLE ops.share_link
      ADD CONSTRAINT share_link_counts_nonneg CHECK ("openCount" >= 0 AND "downloadCount" >= 0);
  END IF;
END $$;

ALTER TABLE ops.share_link_event
  ADD COLUMN IF NOT EXISTS "uaFamily" text,
  ADD COLUMN IF NOT EXISTS "deviceLabel" text;

ALTER TABLE ops.client_portal_submission
  ADD COLUMN IF NOT EXISTS "contactRole" text,
  ADD COLUMN IF NOT EXISTS "poFileId" uuid REFERENCES ops.stored_file ("id"),
  ADD COLUMN IF NOT EXISTS "documentId" uuid REFERENCES ops.document ("id"),
  ADD COLUMN IF NOT EXISTS "ipHash" text,
  ADD COLUMN IF NOT EXISTS "poToFollow" boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "client_portal_submission_shareLinkId_createdAt_idx"
  ON ops.client_portal_submission ("shareLinkId", "createdAt");

-- The order status page's "Latest" line (board 230 /s): words KB writes for the client, never an internal note.
ALTER TABLE ops."order"
  ADD COLUMN IF NOT EXISTS "clientStatusNote" text,
  ADD COLUMN IF NOT EXISTS "clientStatusNoteAt" timestamptz(3);

COMMIT;
