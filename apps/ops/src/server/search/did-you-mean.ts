import 'server-only'
import { partKey } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'

/**
 * Board 211 "no results" (S31-T05): up to two close spellings from the references and part keys in the index,
 * each with how many records it finds. One statement; part numbers are compacted first (6316C4 → 6316-C4).
 */
export interface Suggestion {
  text: string
  count: number
}

export async function didYouMean(q: string): Promise<Suggestion[]> {
  const typed = q.trim().toUpperCase()
  const key = partKey(q)
  if (typed.length < 3) return []
  const rows = await opsDb.$queryRaw<Array<{ text: string; count: number }>>(Prisma.sql`
    WITH forms AS (
      SELECT r AS text, ops.trgm_similarity(r, ${typed}) AS score
        FROM ops.search_document s, unnest(s.refs) r
       WHERE ops.immutable_array_to_string(s.refs, ' ') ILIKE ${'%' + typed.slice(0, 4).replace(/[%_]/g, '') + '%'}
      UNION ALL
      SELECT p AS text, ops.trgm_similarity(p, ${key}) AS score
        FROM ops.search_document s, unnest(s."partNosNorm") p
       WHERE length(${key}) >= 3
         AND ops.immutable_array_to_string(s."partNosNorm", ' ') ILIKE ${'%' + key.slice(0, 4) + '%'}
    )
    SELECT text, count(*)::int AS count
      FROM forms
     WHERE score >= 0.4 AND text <> ${typed} AND text <> ${key}
     GROUP BY text
     ORDER BY max(score) DESC, count(*) DESC
     LIMIT 2`)
  return rows
}

/** "No results for '6316C4'. Did you mean 6316-C4 (3 results) or 6316-C3 (12)?" */
export function noResultsSentence(q: string, s: readonly Suggestion[]): string {
  const head = `No results for ‘${q}’.`
  if (s.length === 0) return `${head} Try fewer words, or another spelling.`
  const [a, b] = s
  return `${head} Did you mean ${a!.text} (${a!.count} result${a!.count === 1 ? '' : 's'})${b ? ` or ${b.text} (${b.count})` : ''}?`
}
