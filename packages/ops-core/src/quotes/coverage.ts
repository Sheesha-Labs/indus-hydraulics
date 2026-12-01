/**
 * The recipient's outcome from what a supplier quoted (S15-T03): every RFQ line priced or offered as an
 * alternative → quoted; some priced, others to follow or missing → partial_quote; every line regretted →
 * regretted. A reply that maps to no RFQ line changes nothing (null).
 */
export type RecipientOutcome = 'quoted' | 'partial_quote' | 'regretted'

export function recipientOutcome(
  rfqLineIds: readonly string[],
  captured: ReadonlyArray<{ enquiryLineId: string | null; kind: string }>
): RecipientOutcome | null {
  const byLine = new Map<string, Set<string>>()
  for (const c of captured) {
    if (!c.enquiryLineId) continue
    const s = byLine.get(c.enquiryLineId) ?? new Set<string>()
    s.add(c.kind)
    byLine.set(c.enquiryLineId, s)
  }
  if (!byLine.size) return null
  const priced = (k: Set<string>) =>
    [...k].some(
      (x) => x === 'exact' || x === 'alternative' || x === 'conditional' || x === 'partial'
    )
  const asked = rfqLineIds.length ? rfqLineIds : [...byLine.keys()]
  const states = asked.map((id) => byLine.get(id))
  if (states.every((k) => k && [...k].every((x) => x === 'regret'))) return 'regretted'
  if (
    states.every((k) => k && (priced(k) || [...k].every((x) => x === 'regret'))) &&
    states.some((k) => k && priced(k))
  )
    return 'quoted'
  return states.some((k) => k && priced(k))
    ? 'partial_quote'
    : states.some((k) => k)
      ? 'partial_quote'
      : null
}
