import type { Expected } from './cases'

/**
 * Scores one run of the tender_requirements suite (S32-T02): recall of the expected demands (category and words),
 * page exactness for every expected demand found with a page, and quote resolution for every row emitted without
 * a question. Bars: recall ≥ 0.9, page 100 %, resolution 100 %.
 */
export interface ScoredRow {
  category: string
  text: string
  page: number
  unsure: boolean
  resolved: boolean
}

export interface CaseResult {
  id: string
  expected: readonly Expected[]
  rows: readonly ScoredRow[]
}

export function scoreTender(results: readonly CaseResult[]) {
  let expected = 0
  let found = 0
  let paged = 0
  let pageRight = 0
  let emitted = 0
  let resolved = 0
  const failures: Array<{ id: string; what: string }> = []
  for (const r of results) {
    for (const e of r.expected) {
      expected += 1
      const hit = r.rows.find((x) => e.categories.includes(x.category) && e.match.test(x.text))
      if (!hit) {
        failures.push({ id: r.id, what: `missing ${e.match}` })
        continue
      }
      found += 1
      if (e.page !== undefined) {
        paged += 1
        if (hit.page === e.page) pageRight += 1
        else failures.push({ id: r.id, what: `${e.match} on page ${hit.page}, expected ${e.page}` })
      }
    }
    for (const x of r.rows) {
      if (x.unsure) continue
      emitted += 1
      if (x.resolved) resolved += 1
      else failures.push({ id: r.id, what: `unresolved quote for “${x.text}”` })
    }
  }
  const recall = expected ? found / expected : 1
  const pageExact = paged ? pageRight / paged : 1
  const resolution = emitted ? resolved / emitted : 1
  return {
    expected,
    found,
    recall: Number(recall.toFixed(3)),
    pageExact: Number(pageExact.toFixed(3)),
    resolution: Number(resolution.toFixed(3)),
    passes: recall >= 0.9 && pageExact === 1 && resolution === 1,
    failures,
  }
}
