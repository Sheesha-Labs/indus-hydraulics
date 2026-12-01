/**
 * Confidence of one captured quote line (S15-T01a, ADR-12). Code decides it from the evidence; the model's own
 * opinion is never asked.
 *
 *   Sure    part or description, quantity, unit price and currency all read: each quote found again exactly (or
 *           fuzzily) in the source and each number parsed.
 *   Likely  one soft check fails: a value found only fuzzily or only on its page (a scan), the unit taken from a
 *           column heading, or the line known by its description alone.
 *   Unsure  any required value not found or not parsed ("can't read"), the currency unknown, or a doubt on a value.
 *
 * A regret or a "to follow" line has no price to read; its description decides.
 */
export type SpanState = 'exact' | 'fuzzy' | 'page_only' | 'unresolved' | 'none'
export type QuoteConfidence = 'sure' | 'likely' | 'unsure'

export interface QuoteLineEvidence {
  kind: 'quoted' | 'regret' | 'to_follow' | 'alternative'
  /** The best span of the part number or the description. */
  identity: SpanState
  hasPartNo: boolean
  qty: { span: SpanState; parsed: boolean }
  unitPrice: { span: SpanState; parsed: boolean }
  currencyKnown: boolean
  uomFromHeader: boolean
  /** Fields the model doubted ("qty", "unitPrice" …). */
  doubts: readonly string[]
}

const found = (s: SpanState) => s === 'exact' || s === 'fuzzy' || s === 'page_only'
const soft = (s: SpanState) => s === 'fuzzy' || s === 'page_only'

export function quoteLineConfidence(e: QuoteLineEvidence): {
  confidence: QuoteConfidence
  reasons: string[]
} {
  const unsure: string[] = []
  const likely: string[] = []
  if (!found(e.identity)) unsure.push('The part or description is not in the source')
  const priced = e.kind === 'quoted' || e.kind === 'alternative'
  if (priced) {
    if (!found(e.unitPrice.span)) unsure.push('The unit price is not in the source')
    else if (!e.unitPrice.parsed) unsure.push("The unit price can't be read")
    if (!found(e.qty.span)) likely.push('No quantity printed on the line')
    else if (!e.qty.parsed) unsure.push("The quantity can't be read")
    if (!e.currencyKnown) unsure.push('The currency is not stated')
    for (const f of ['unitPrice', 'qty', 'currency', 'lineTotal'])
      if (e.doubts.includes(f))
        unsure.push(`A doubt on ${f === 'unitPrice' ? 'the unit price' : f}`)
    if (soft(e.unitPrice.span) || soft(e.qty.span)) likely.push('Read from a fuzzy or scanned span')
    if (e.uomFromHeader) likely.push('Unit taken from a column heading')
  }
  if (soft(e.identity)) likely.push('Part or description read from a fuzzy or scanned span')
  if (!e.hasPartNo) likely.push('Known by its description only')
  if (unsure.length) return { confidence: 'unsure', reasons: unsure }
  if (likely.length) return { confidence: 'likely', reasons: likely }
  return { confidence: 'sure', reasons: [] }
}

/** Share of Unsure values, for the escalation rule (capture.rules.escalateUnsurePct). */
export function unsureShareOf(confidences: readonly QuoteConfidence[]): number {
  return confidences.length
    ? confidences.filter((c) => c === 'unsure').length / confidences.length
    : 0
}
