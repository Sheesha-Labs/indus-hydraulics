import { amountAtRate, amountOverRate } from '../fx/rate-decimal'

/**
 * Board 163 · a part's price history (S29-T02). Pure. Every observation converts at its own FX (the rate locked on
 * the supplier quote at capture, or the quotation's), never today's; a row without FX is left off the chart and
 * flagged in the table. USD goes through the AED peg (settings fx.sanity.usdPeg).
 */
export interface PriceObservation {
  source: 'supplier_quote' | 'quotation'
  /** YYYY-MM-DD */
  on: string | null
  /** The supplier's short name for a supplier quote; ignored for a quotation. */
  label: string
  companyId: string | null
  unitPrice: string
  currency: string | null
  /** AED per unit of `currency`, at the time. */
  fxAedPerUnit: string | null
  leadText: string | null
  marginPct: string | null
  outcome: string | null
}

export interface ChartSeries {
  key: string
  label: string
  kind: 'supplier' | 'quoted' | 'won'
  points: Array<{ on: string; value: number }>
}

const aed = (o: PriceObservation): string | null =>
  o.currency === 'AED'
    ? o.unitPrice
    : o.fxAedPerUnit
      ? amountAtRate(o.unitPrice, o.fxAedPerUnit)
      : null

export function observationAed(o: PriceObservation): string | null {
  return aed(o)
}

export function toChartSeries(
  rows: readonly PriceObservation[],
  display: 'AED' | 'USD',
  usdPeg: string
): { series: ChartSeries[]; dropped: number } {
  const by = new Map<string, ChartSeries>()
  let dropped = 0
  for (const o of rows) {
    const inAed = aed(o)
    if (!o.on || inAed == null) {
      dropped += 1
      continue
    }
    const value = Number(display === 'USD' ? amountOverRate(inAed, usdPeg) : inAed)
    const isWon = o.source === 'quotation' && o.outcome === 'won'
    const key =
      o.source === 'quotation' ? (isWon ? 'won' : 'quoted') : `s:${o.companyId ?? o.label}`
    const s =
      by.get(key) ??
      ({
        key,
        label: o.source === 'quotation' ? (isWon ? 'Won' : 'Indus quoted') : o.label,
        kind: o.source === 'quotation' ? (isWon ? 'won' : 'quoted') : 'supplier',
        points: [],
      } satisfies ChartSeries)
    s.points.push({ on: o.on, value })
    by.set(key, s)
  }
  const series = [...by.values()].map((s) => ({
    ...s,
    points: s.points.sort((a, b) => a.on.localeCompare(b.on)),
  }))
  return { series, dropped }
}

/** The median margin over the quotations that carry one, with how many and how many were won. */
export function typicalMargin(rows: readonly PriceObservation[]): {
  medianPct: number | null
  count: number
  won: number
} {
  const q = rows.filter((r) => r.source === 'quotation' && r.marginPct != null)
  const xs = q.map((r) => Number(r.marginPct)).sort((a, b) => a - b)
  const m = Math.floor(xs.length / 2)
  const median = xs.length ? (xs.length % 2 ? xs[m]! : (xs[m - 1]! + xs[m]!) / 2) : null
  return {
    medianPct: median == null ? null : Math.round(median * 10) / 10,
    count: q.length,
    won: rows.filter((r) => r.source === 'quotation' && r.outcome === 'won').length,
  }
}

export interface BestSupplier {
  companyId: string
  label: string
  aed: string
  reasons: string[]
}

/**
 * The top three suppliers for this part: each supplier's latest price, cheapest in AED first, then ex-stock, then
 * reply rate; with the reasons that put them there.
 */
export function bestSuppliers(
  rows: readonly PriceObservation[],
  replyRatePct: Readonly<Record<string, number>>
): BestSupplier[] {
  const latest = new Map<string, PriceObservation & { aedValue: string }>()
  for (const o of rows) {
    if (o.source !== 'supplier_quote' || !o.companyId) continue
    const v = aed(o)
    if (v == null) continue
    const cur = latest.get(o.companyId)
    if (!cur || (o.on ?? '') > (cur.on ?? '')) latest.set(o.companyId, { ...o, aedValue: v })
  }
  const stock = (o: PriceObservation) => /stock/i.test(o.leadText ?? '')
  const ranked = [...latest.values()].sort(
    (a, b) =>
      Number(a.aedValue) - Number(b.aedValue) ||
      Number(stock(b)) - Number(stock(a)) ||
      (replyRatePct[b.companyId!] ?? 0) - (replyRatePct[a.companyId!] ?? 0)
  )
  return ranked.slice(0, 3).map((o, i) => ({
    companyId: o.companyId!,
    label: o.label,
    aed: o.aedValue,
    reasons: [
      ...(i === 0 ? ['Cheapest landed'] : []),
      ...(stock(o) ? ['Ex-stock'] : []),
      ...(replyRatePct[o.companyId!] != null
        ? [`${Math.round(replyRatePct[o.companyId!]!)}% reply`]
        : []),
    ],
  }))
}
