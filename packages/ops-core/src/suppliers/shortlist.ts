import { scoreCandidate, type GroupNeed, type SupplierFacts } from './scoring'

/**
 * The shortlist for one trade group (S12-T03): eligible suppliers best first (ties by name, so the order never
 * depends on the query), at most `maxPerGroup`, honestly fewer; the excluded with their reason; and the currency
 * each one is asked to quote in, with why.
 *
 *   UAE supplier          AED, no FOB port asked
 *   quotes in a currency  that currency (JPY for a Japanese maker that quotes in yen), port asked
 *   otherwise             USD, port asked
 */
export interface ShortlistPick {
  supplierId: string
  name: string
  score: number
  reasons: string[]
  currency: { code: string; reason: string; askPort: boolean }
}

export interface Shortlist {
  picked: ShortlistPick[]
  excluded: Array<{ supplierId: string; name: string; reason: string }>
}

export function askCurrency(
  f: Pick<SupplierFacts, 'country' | 'quotesCurrency'>
): ShortlistPick['currency'] {
  if (f.country?.toUpperCase() === 'AE')
    return { code: 'AED', reason: 'UAE supplier: AED, no port', askPort: false }
  if (f.quotesCurrency)
    return {
      code: f.quotesCurrency.toUpperCase(),
      reason: `Quotes in ${f.quotesCurrency.toUpperCase()}`,
      askPort: true,
    }
  return { code: 'USD', reason: 'USD with the port of loading', askPort: true }
}

/**
 * Whether a supplier has any evidence for this group: its trade or one of its brands on the line card, or a past
 * quote of one of its parts or in its trade. Without it the supplier is not a candidate at all (not "excluded").
 */
export function relevantTo(f: SupplierFacts, need: GroupNeed): boolean {
  const brands = new Set(need.brands.map((b) => b.toLowerCase()))
  const parts = new Set(need.partNos.map((p) => p.toUpperCase().replace(/[^A-Z0-9]/g, '')))
  return (
    f.lineCardMatches.some(
      (m) =>
        (need.tradeId && m.tradeId === need.tradeId) ||
        (m.brand && brands.has(m.brand.toLowerCase()))
    ) ||
    f.pastQuotes.some(
      (q) =>
        (need.tradeId && q.tradeId === need.tradeId) ||
        (q.partNoNorm && parts.has(q.partNoNorm.toUpperCase().replace(/[^A-Z0-9]/g, '')))
    )
  )
}

export function shortlistForGroup(
  candidates: readonly SupplierFacts[],
  need: GroupNeed,
  maxPerGroup: number
): Shortlist {
  const scored = candidates
    .filter((c) => relevantTo(c, need))
    .map((c) => ({ facts: c, s: scoreCandidate(c, need) }))
  const eligible = scored
    .filter((x) => !x.s.excluded)
    .sort(
      (a, b) =>
        b.s.score - a.s.score ||
        a.s.name.localeCompare(b.s.name) ||
        a.s.supplierId.localeCompare(b.s.supplierId)
    )
  return {
    picked: eligible.slice(0, Math.max(0, maxPerGroup)).map((x) => ({
      supplierId: x.s.supplierId,
      name: x.s.name,
      score: x.s.score,
      reasons: x.s.reasons,
      currency: askCurrency(x.facts),
    })),
    excluded: scored
      .filter((x) => x.s.excluded)
      .map((x) => ({ supplierId: x.s.supplierId, name: x.s.name, reason: x.s.excluded! }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
}
