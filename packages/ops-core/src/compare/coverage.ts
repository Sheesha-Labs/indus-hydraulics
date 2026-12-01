import type { CompareMatrix } from './matrix'

/**
 * Coverage where the choice is made (S16, boards 151 and 169). Coverage % is lines with two or more quotes over all
 * live lines; price confidence is low on a single quote. A line "has a source or a decision" when it has a current
 * pick or a terminal decision (not quoted, regretted, to follow).
 */
export const DECIDED_STATUSES = ['not_quoted', 'regretted', 'to_follow'] as const

export interface EnquiryCoverage {
  lines: number
  twoPlus: number
  one: number
  none: number
  /** Whole percent. */
  coveragePct: number
  sourcedOrDecided: number
  /** Lines with neither a pick nor a decision. */
  needsYou: number
}

export function enquiryCoverage(m: CompareMatrix, picked: ReadonlySet<string>): EnquiryCoverage {
  const live = m.rows.filter((r) => r.line.status !== 'cancelled')
  const two = live.filter((r) => r.quoteCount >= 2).length
  const one = live.filter((r) => r.quoteCount === 1).length
  const decided = live.filter(
    (r) =>
      picked.has(r.line.id) || (DECIDED_STATUSES as readonly string[]).includes(r.line.status ?? '')
  ).length
  return {
    lines: live.length,
    twoPlus: two,
    one,
    none: live.length - two - one,
    coveragePct: live.length ? Math.round((two / live.length) * 100) : 0,
    sourcedOrDecided: decided,
    needsYou: live.length - decided,
  }
}

export type PriceConfidence = 'low' | 'ok'
export const priceConfidence = (quoteCount: number): PriceConfidence =>
  quoteCount <= 1 ? 'low' : 'ok'
