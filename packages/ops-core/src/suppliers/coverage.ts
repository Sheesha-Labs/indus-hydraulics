/**
 * Coverage of a trade group by known suppliers (S12-T03; S13-T03 reads it for research, board 122): none eligible
 * is uncovered, one is thin, two or more is covered.
 */
export type Coverage = 'uncovered' | 'thin' | 'covered'

export function coverageLabel(eligibleCount: number): Coverage {
  return eligibleCount <= 0 ? 'uncovered' : eligibleCount === 1 ? 'thin' : 'covered'
}
