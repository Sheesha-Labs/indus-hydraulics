import 'server-only'
import { opsDb } from '@indus/ops-db'

/** The kinds the search index holds by record (mail and attachments are indexed on their own tables). */
export const INDEXED_KINDS = [
  'enquiry',
  'quotation',
  'supplier_rfq',
  'supplier_quote',
  'order',
  'supplier_po',
  'claim',
  'company',
  'contact',
  'part',
  'tender',
  'document',
] as const
export type IndexedSearchKind = (typeof INDEXED_KINDS)[number]

export const SEARCH_REINDEX_REQUESTED = 'ops/search.reindex.requested' as const

/** One batch (≤ 500) of one kind after `after`; the next cursor, or null when the kind is done. */
export async function reindexBatch(
  kind: IndexedSearchKind,
  after: string | null
): Promise<string | null> {
  const rows = await opsDb.$queryRaw<Array<{ last: string | null }>>`
    SELECT ops.reindex_search_documents(${kind}::ops."SearchKind", ${after}::uuid, 500)::text AS last`
  return rows[0]?.last ?? null
}
