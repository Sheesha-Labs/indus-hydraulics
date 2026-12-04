/**
 * Win and loss (S33-T01, board 54): an enquiry's outcome from its stage and its latest sent quotation, the price
 * gap to a winning price, and the win rate. A sent quotation with no decision `lapseAfterDays` after its validity
 * counts as lapsed (settings `reports.lapse_after_days`). Pure.
 */
export type Outcome = 'won' | 'lost' | 'lapsed' | 'open'

export function outcomeOf(
  e: { stage: string },
  q: { validUntil: Date | null } | null,
  now: Date,
  lapseAfterDays: number
): Outcome {
  if (e.stage === 'won') return 'won'
  if (e.stage === 'lost') return 'lost'
  if (q?.validUntil && now.getTime() > q.validUntil.getTime() + lapseAfterDays * 86_400_000)
    return 'lapsed'
  return 'open'
}

/** (winning − ours) / ours: negative when the winner was cheaper. Null without both figures. */
export function priceGapPct(winningAed: number | null, oursAed: number | null): number | null {
  if (winningAed === null || oursAed === null || oursAed === 0) return null
  return ((winningAed - oursAed) / oursAed) * 100
}

export function winRate(c: { won: number; lost: number; lapsed: number }): number | null {
  const decided = c.won + c.lost + c.lapsed
  return decided ? (c.won / decided) * 100 : null
}
