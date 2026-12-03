import {
  INDEXED_KINDS,
  reindexBatch,
  SEARCH_REINDEX_REQUESTED,
  type IndexedSearchKind,
} from '../../server/search/reindex'
import { defineOpsFunction } from '../define'

/**
 * ops.search.reindex (S31-T01): rebuilds the search index on request only (Settings › Data, "Rebuild search
 * index"; never scheduled): each kind in batches of at most 500 rows, each batch its own step, a second apart. The
 * first batch of a kind also drops rows whose record is gone. Bulk lane, one run at a time.
 */
export const searchReindex = defineOpsFunction(
  {
    id: 'ops.search.reindex',
    lane: 'bulk',
    retries: 2,
    pause: 'exempt',
    perKey: { key: '"search-reindex"', limit: 1 },
  },
  { event: SEARCH_REINDEX_REQUESTED },
  async ({ event, step }) => {
    const only = event.data.kind as IndexedSearchKind | undefined
    const kinds =
      only && (INDEXED_KINDS as readonly string[]).includes(only) ? [only] : INDEXED_KINDS
    const done: Record<string, number> = {}
    for (const kind of kinds) {
      let cursor: string | null = null
      let batches = 0
      do {
        const after: string | null = cursor
        cursor = await step.run(`${kind}-${batches}`, () => reindexBatch(kind, after))
        batches += 1
        if (cursor) await step.sleep(`${kind}-${batches}-pause`, '1s')
      } while (cursor)
      done[kind] = batches
    }
    return done
  }
)
