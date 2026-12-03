// The gap to the winning price on a lost enquiry (S22-T05, board 29). Pure.

export const LOST_REASONS = [
  'price',
  'lead_time',
  'specification',
  'went_direct_to_oem',
  'no_decision',
  'cancelled',
  'other',
] as const
export type LostReasonKey = (typeof LOST_REASONS)[number]
export const LOST_REASON_LABEL: Record<LostReasonKey, string> = {
  price: 'Price',
  lead_time: 'Lead time',
  specification: 'Specification',
  went_direct_to_oem: 'Went direct to OEM',
  no_decision: 'No decision',
  cancelled: 'Cancelled',
  other: 'Other',
}

/**
 * Gap to our quote = (winning − our total) / our total ("−9.5%"). "Our cost was n% above" = (landed − winning) /
 * winning, only when landed is above the winning price. Per line, when line winning prices are given: how many lines
 * our landed cost alone was above the winning price. All in the quotation currency; one decimal.
 */
export function lossGap(i: {
  winning: number | null
  ourTotal: number
  landedTotal: number | null
  lines?: ReadonlyArray<{ winning: number | null; landed: number | null }>
}): {
  gapPct: number | null
  costAbovePct: number | null
  linesAbove: { above: number; of: number } | null
  sentence: string | null
} {
  const r1 = (x: number) => Math.round(x * 10) / 10
  const gapPct =
    i.winning !== null && i.winning > 0 && i.ourTotal > 0
      ? r1(((i.winning - i.ourTotal) / i.ourTotal) * 100)
      : null
  const costAbovePct =
    i.winning !== null && i.winning > 0 && i.landedTotal !== null && i.landedTotal > i.winning
      ? r1(((i.landedTotal - i.winning) / i.winning) * 100)
      : null
  const priced = (i.lines ?? []).filter((l) => l.winning !== null && l.landed !== null)
  const linesAbove = priced.length
    ? { above: priced.filter((l) => l.landed! > l.winning!).length, of: priced.length }
    : null
  const parts = [
    gapPct !== null ? `${gapPct > 0 ? '+' : gapPct < 0 ? '−' : ''}${Math.abs(gapPct)}%` : null,
    costAbovePct !== null ? `our cost was ${costAbovePct}% above` : null,
  ].filter(Boolean)
  return { gapPct, costAbovePct, linesAbove, sentence: parts.length ? parts.join(' · ') : null }
}
