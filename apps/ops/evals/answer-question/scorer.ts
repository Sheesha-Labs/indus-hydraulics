import type { TypedQuery } from '@indus/ops-core'
import type { AnswerCase } from './cases'

/** Every expected field must match (deep for objects and arrays); the bar is 18 of 20. */
export function scoreAnswers(results: ReadonlyArray<{ c: AnswerCase; got: TypedQuery | null }>) {
  const failures: Array<{ id: string; what: string }> = []
  for (const { c, got } of results) {
    if (!got) {
      failures.push({ id: c.id, what: 'no query' })
      continue
    }
    for (const [k, v] of Object.entries(c.expect)) {
      const g = (got as Record<string, unknown>)[k]
      const same =
        typeof v === 'string' && typeof g === 'string'
          ? v.toLowerCase() === g.toLowerCase()
          : JSON.stringify(v) === JSON.stringify(g)
      if (!same)
        failures.push({
          id: c.id,
          what: `${k}: expected ${JSON.stringify(v)}, got ${JSON.stringify(g)}`,
        })
    }
  }
  const passed = results.length - new Set(failures.map((f) => f.id)).size
  return {
    cases: results.length,
    passed,
    passes: passed >= Math.ceil(results.length * 0.9),
    failures,
  }
}
