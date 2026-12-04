import type { RevisionDiffRow } from './diff'

/**
 * What a revision means for the suppliers (S23-T01, board 24). For each changed line, against the selected supplier
 * quote line (what we priced from):
 *
 *   qty up, within the quantity the supplier quoted     recalculate  "Recalculate · same unit price"
 *   qty up, beyond the quoted quantity                  re_quote     "Re-quote <RFQ> · quoted for <n>"
 *   qty down, at or above the supplier's MOQ            holds        "Existing price holds"
 *   qty down, below the supplier's MOQ                  re_quote     "Re-quote <RFQ> · below MOQ <n>"
 *   spec changed                                        re_quote     "Re-quote <RFQ> · spec changed"
 *   added                                               allocate     "New line · allocate to <group>"
 *   removed                                             drop         "Drop from <RFQ>"
 *   a changed line with no selected price               re_quote on every RFQ that asked it ("Ask again")
 *
 * (decision) Ops stores no supplier price breaks, so the break rule of the prompt book is the quoted quantity and
 * the MOQ the supplier gave. Then per supplier RFQ: the lines to re-quote, add and drop, and the lines whose price
 * holds. Delta value per line (qty change × our unit rate) for the revision draft. Pure.
 */

export type ImpactKind = 'none' | 'recalculate' | 're_quote' | 'holds' | 'allocate' | 'drop'

export interface LineSource {
  /** The selected supplier quote line's quantities (null when nothing is selected). */
  quotedQty: number | null
  moq: number | null
  /** The RFQ the selected price came from. */
  rfq: { id: string; ref: string } | null
  /** Every sent RFQ that asked this line (for a line with no selected price). */
  askedOn: ReadonlyArray<{ id: string; ref: string }>
  /** Our unit rate on the current quotation, for the delta. */
  rate: number | null
}

export interface GroupTarget {
  groupName: string | null
  rfqs: ReadonlyArray<{ id: string; ref: string }>
}

export interface ImpactRow extends RevisionDiffRow {
  impact: ImpactKind
  impactText: string
  rfqs: Array<{ id: string; ref: string }>
  deltaValue: number | null
}

export interface RfqImpactSummary {
  rfqId: string
  rfqRef: string
  reQuote: number[]
  add: number[]
  drop: number[]
  holds: number[]
}

export interface RevisionImpact {
  rows: ImpactRow[]
  rfqs: RfqImpactSummary[]
  /** No supplier hears about it: the revision is drafted at once. */
  supplierImpact: boolean
  needsNewPrices: boolean
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ''))

export function lineImpact(
  row: RevisionDiffRow,
  src: LineSource | null,
  group: GroupTarget | null
): Pick<ImpactRow, 'impact' | 'impactText' | 'rfqs' | 'deltaValue'> {
  const rate = src?.rate ?? null
  const delta =
    rate !== null && row.r1Qty !== null && row.r2Qty !== null
      ? (row.r2Qty - row.r1Qty) * rate
      : rate !== null && row.change === 'removed' && row.r1Qty !== null
        ? -row.r1Qty * rate
        : null
  const asked = src?.rfq ? [src.rfq] : [...(src?.askedOn ?? [])]
  const refs = asked.map((r) => r.ref).join(', ')
  switch (row.change) {
    case 'unchanged':
      return { impact: 'none', impactText: '—', rfqs: [], deltaValue: 0 }
    case 'added':
      return {
        impact: 'allocate',
        impactText: group?.groupName
          ? `New line · allocate to ${group.groupName}`
          : 'New line · allocate to a trade group',
        rfqs: [...(group?.rfqs ?? [])],
        deltaValue: null,
      }
    case 'removed':
      return {
        impact: 'drop',
        impactText: refs ? `Drop from ${refs}` : 'Drop',
        rfqs: asked,
        deltaValue: delta,
      }
    case 'spec_changed':
      return {
        impact: 're_quote',
        impactText: refs ? `Re-quote ${refs} · spec changed` : 'Ask again · spec changed',
        rfqs: asked,
        deltaValue: null,
      }
    case 'qty_up': {
      if (!src?.rfq)
        return {
          impact: 're_quote',
          impactText: refs ? `Ask ${refs} again · no price selected` : 'No price selected yet',
          rfqs: asked,
          deltaValue: null,
        }
      if (src.quotedQty !== null && row.r2Qty !== null && row.r2Qty <= src.quotedQty)
        return {
          impact: 'recalculate',
          impactText: 'Recalculate · same unit price',
          rfqs: [],
          deltaValue: delta,
        }
      return {
        impact: 're_quote',
        impactText:
          src.quotedQty !== null
            ? `Re-quote ${src.rfq.ref} · quoted for ${fmt(src.quotedQty)}`
            : `Re-quote ${src.rfq.ref} · quantity up`,
        rfqs: [src.rfq],
        deltaValue: null,
      }
    }
    case 'qty_down': {
      if (src?.rfq && src.moq !== null && row.r2Qty !== null && row.r2Qty < src.moq)
        return {
          impact: 're_quote',
          impactText: `Re-quote ${src.rfq.ref} · below MOQ ${fmt(src.moq)}`,
          rfqs: [src.rfq],
          deltaValue: null,
        }
      return {
        impact: 'holds',
        impactText: 'Existing price holds',
        rfqs: src?.rfq ? [src.rfq] : [],
        deltaValue: delta,
      }
    }
  }
}

export function revisionImpact(
  rows: readonly RevisionDiffRow[],
  sources: ReadonlyMap<string, LineSource>,
  groupFor: (row: RevisionDiffRow) => GroupTarget | null
): RevisionImpact {
  const out: ImpactRow[] = rows.map((r) => ({
    ...r,
    ...lineImpact(r, r.lineId ? (sources.get(r.lineId) ?? null) : null, groupFor(r)),
  }))
  const by = new Map<string, RfqImpactSummary>()
  const slot = (rfq: { id: string; ref: string }) => {
    let s = by.get(rfq.id)
    if (!s) {
      s = { rfqId: rfq.id, rfqRef: rfq.ref, reQuote: [], add: [], drop: [], holds: [] }
      by.set(rfq.id, s)
    }
    return s
  }
  out.forEach((r, i) => {
    const no = r.lineNo ?? -(i + 1)
    for (const rfq of r.rfqs) {
      const s = slot(rfq)
      if (r.impact === 're_quote') s.reQuote.push(no)
      else if (r.impact === 'allocate') s.add.push(no)
      else if (r.impact === 'drop') s.drop.push(no)
      else if (r.impact === 'holds') s.holds.push(no)
    }
  })
  const rfqs = [...by.values()].sort((a, b) => a.rfqRef.localeCompare(b.rfqRef))
  return {
    rows: out,
    rfqs,
    supplierImpact: out.some((r) => ['re_quote', 'allocate', 'drop'].includes(r.impact)),
    needsNewPrices: out.some((r) => r.impact === 're_quote' || r.impact === 'allocate'),
  }
}

/** "R2 (re-quote #3, add #10, drop #6)" or "(#7 qty down, existing price holds)". */
export function rfqImpactSentence(s: RfqImpactSummary): string {
  const nums = (xs: number[]) => xs.map((n) => (n > 0 ? `#${n}` : 'new line')).join(', ')
  const parts = [
    s.reQuote.length ? `re-quote ${nums(s.reQuote)}` : null,
    s.add.length ? `add ${nums(s.add)}` : null,
    s.drop.length ? `drop ${nums(s.drop)}` : null,
  ].filter(Boolean)
  if (parts.length) return parts.join(', ')
  return s.holds.length ? `${nums(s.holds)} qty down, existing price holds` : 'no change'
}
