/**
 * Board 59 · catalogue link (S29-T06). Pure: how sure a catalogue product is the line's part, and the decision the
 * threshold (settings catalogue.match) proposes. Deterministic: no model.
 *   mpn_exact      the product's own number equals the line's: 100 (95 when the brand differs)
 *   variant_exact  a variant's part number equals the line's: 98
 *   cross_ref      the website cross-references the line's number: 90 when direct, 75 otherwise
 *   trigram        the description is close to the product title: similarity × 100, at most 85
 * A named brand that differs costs 15 more on the cross-reference and trigram paths.
 */
export type MatchMethod =
  'mpn_exact' | 'variant_exact' | 'cross_ref' | 'trigram' | 'manual' | 'none'
export type MatchStatus = 'matched' | 'to_check' | 'no_match' | 'rejected'

export interface CandidateIn {
  method: Exclude<MatchMethod, 'manual' | 'none'>
  brandName: string | null
  crossRefCompatibility?: string | null
  /** 0..1 for trigram. */
  similarity?: number
}

const sameBrand = (a: string | null, b: string | null) =>
  !a || !b || a.trim().toLowerCase() === b.trim().toLowerCase()

export function scoreCatalogueCandidate(
  lineBrand: string | null,
  c: CandidateIn
): { confidencePct: number; method: MatchMethod; reasons: string[] } {
  const reasons: string[] = []
  let pct: number
  switch (c.method) {
    case 'mpn_exact':
      pct = sameBrand(lineBrand, c.brandName) ? 100 : 95
      reasons.push('Same part number as the product')
      break
    case 'variant_exact':
      pct = 98
      reasons.push('Same part number as a variant')
      break
    case 'cross_ref':
      pct =
        c.crossRefCompatibility === 'direct' || c.crossRefCompatibility === 'superseded_by_us'
          ? 90
          : 75
      reasons.push(
        pct === 90 ? 'Direct cross-reference on the website' : 'Compatible cross-reference'
      )
      break
    case 'trigram':
      pct = Math.min(85, Math.round((c.similarity ?? 0) * 100))
      reasons.push('Description close to the product title')
      break
  }
  if (!sameBrand(lineBrand, c.brandName) && c.method !== 'mpn_exact') {
    pct -= 15
    reasons.push('Brand differs')
  }
  return { confidencePct: Math.max(0, pct), method: c.method, reasons }
}

export function classifyMatch(confidencePct: number | null, thresholdPct: number): MatchStatus {
  if (confidencePct == null || confidencePct <= 0) return 'no_match'
  return confidencePct >= thresholdPct ? 'matched' : 'to_check'
}
