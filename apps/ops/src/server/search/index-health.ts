import 'server-only'
import { opsDb } from '@indus/ops-db'

/**
 * Search index health (S31-T01): per indexed kind, how many live records have no search row and how many rows
 * point at nothing. Read by Settings › Data next to "Rebuild search index". Each count is an anti-join on the
 * (kind, recordId) unique index.
 */
export interface IndexHealthRow {
  kind: string
  missing: number
  orphaned: number
}

export function countMissing(): Promise<IndexHealthRow[]> {
  return opsDb.$queryRaw<IndexHealthRow[]>`
    SELECT 'enquiry' AS kind,
           (SELECT count(*)::int FROM ops."enquiry" r WHERE r."mergedIntoId" IS NULL
              AND NOT EXISTS (SELECT 1 FROM ops.search_document s WHERE s.kind = 'enquiry' AND s."recordId" = r.id)) AS missing,
           (SELECT count(*)::int FROM ops.search_document s WHERE s.kind = 'enquiry'
              AND NOT EXISTS (SELECT 1 FROM ops."enquiry" r WHERE r.id = s."recordId")) AS orphaned
    UNION ALL
    SELECT 'quotation' AS kind,
           (SELECT count(*)::int FROM ops."quotation" r WHERE true
              AND NOT EXISTS (SELECT 1 FROM ops.search_document s WHERE s.kind = 'quotation' AND s."recordId" = r.id)) AS missing,
           (SELECT count(*)::int FROM ops.search_document s WHERE s.kind = 'quotation'
              AND NOT EXISTS (SELECT 1 FROM ops."quotation" r WHERE r.id = s."recordId")) AS orphaned
    UNION ALL
    SELECT 'supplier_rfq' AS kind,
           (SELECT count(*)::int FROM ops."supplier_rfq" r WHERE true
              AND NOT EXISTS (SELECT 1 FROM ops.search_document s WHERE s.kind = 'supplier_rfq' AND s."recordId" = r.id)) AS missing,
           (SELECT count(*)::int FROM ops.search_document s WHERE s.kind = 'supplier_rfq'
              AND NOT EXISTS (SELECT 1 FROM ops."supplier_rfq" r WHERE r.id = s."recordId")) AS orphaned
    UNION ALL
    SELECT 'supplier_quote' AS kind,
           (SELECT count(*)::int FROM ops."supplier_quote" r WHERE true
              AND NOT EXISTS (SELECT 1 FROM ops.search_document s WHERE s.kind = 'supplier_quote' AND s."recordId" = r.id)) AS missing,
           (SELECT count(*)::int FROM ops.search_document s WHERE s.kind = 'supplier_quote'
              AND NOT EXISTS (SELECT 1 FROM ops."supplier_quote" r WHERE r.id = s."recordId")) AS orphaned
    UNION ALL
    SELECT 'order' AS kind,
           (SELECT count(*)::int FROM ops."order" r WHERE true
              AND NOT EXISTS (SELECT 1 FROM ops.search_document s WHERE s.kind = 'order' AND s."recordId" = r.id)) AS missing,
           (SELECT count(*)::int FROM ops.search_document s WHERE s.kind = 'order'
              AND NOT EXISTS (SELECT 1 FROM ops."order" r WHERE r.id = s."recordId")) AS orphaned
    UNION ALL
    SELECT 'supplier_po' AS kind,
           (SELECT count(*)::int FROM ops."supplier_po" r WHERE true
              AND NOT EXISTS (SELECT 1 FROM ops.search_document s WHERE s.kind = 'supplier_po' AND s."recordId" = r.id)) AS missing,
           (SELECT count(*)::int FROM ops.search_document s WHERE s.kind = 'supplier_po'
              AND NOT EXISTS (SELECT 1 FROM ops."supplier_po" r WHERE r.id = s."recordId")) AS orphaned
    UNION ALL
    SELECT 'claim' AS kind,
           (SELECT count(*)::int FROM ops."claim" r WHERE true
              AND NOT EXISTS (SELECT 1 FROM ops.search_document s WHERE s.kind = 'claim' AND s."recordId" = r.id)) AS missing,
           (SELECT count(*)::int FROM ops.search_document s WHERE s.kind = 'claim'
              AND NOT EXISTS (SELECT 1 FROM ops."claim" r WHERE r.id = s."recordId")) AS orphaned
    UNION ALL
    SELECT 'company' AS kind,
           (SELECT count(*)::int FROM ops."company" r WHERE r."mergedIntoId" IS NULL AND r."archivedAt" IS NULL
              AND NOT EXISTS (SELECT 1 FROM ops.search_document s WHERE s.kind = 'company' AND s."recordId" = r.id)) AS missing,
           (SELECT count(*)::int FROM ops.search_document s WHERE s.kind = 'company'
              AND NOT EXISTS (SELECT 1 FROM ops."company" r WHERE r.id = s."recordId")) AS orphaned
    UNION ALL
    SELECT 'contact' AS kind,
           (SELECT count(*)::int FROM ops."contact" r WHERE r."archivedAt" IS NULL
              AND NOT EXISTS (SELECT 1 FROM ops.search_document s WHERE s.kind = 'contact' AND s."recordId" = r.id)) AS missing,
           (SELECT count(*)::int FROM ops.search_document s WHERE s.kind = 'contact'
              AND NOT EXISTS (SELECT 1 FROM ops."contact" r WHERE r.id = s."recordId")) AS orphaned
    UNION ALL
    SELECT 'part' AS kind,
           (SELECT count(*)::int FROM ops."part" r WHERE r."mergedIntoId" IS NULL AND r."archivedAt" IS NULL
              AND NOT EXISTS (SELECT 1 FROM ops.search_document s WHERE s.kind = 'part' AND s."recordId" = r.id)) AS missing,
           (SELECT count(*)::int FROM ops.search_document s WHERE s.kind = 'part'
              AND NOT EXISTS (SELECT 1 FROM ops."part" r WHERE r.id = s."recordId")) AS orphaned
    UNION ALL
    SELECT 'tender' AS kind,
           (SELECT count(*)::int FROM ops."tender" r WHERE true
              AND NOT EXISTS (SELECT 1 FROM ops.search_document s WHERE s.kind = 'tender' AND s."recordId" = r.id)) AS missing,
           (SELECT count(*)::int FROM ops.search_document s WHERE s.kind = 'tender'
              AND NOT EXISTS (SELECT 1 FROM ops."tender" r WHERE r.id = s."recordId")) AS orphaned
    UNION ALL
    SELECT 'document' AS kind,
           (SELECT count(*)::int FROM ops."document" r WHERE true
              AND NOT EXISTS (SELECT 1 FROM ops.search_document s WHERE s.kind = 'document' AND s."recordId" = r.id)) AS missing,
           (SELECT count(*)::int FROM ops.search_document s WHERE s.kind = 'document'
              AND NOT EXISTS (SELECT 1 FROM ops."document" r WHERE r.id = s."recordId")) AS orphaned`
}
