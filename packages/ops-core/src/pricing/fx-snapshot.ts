import {
  add,
  compare,
  div,
  mul,
  sub,
  toDecimalString,
  type DecimalString,
  type Fixed,
} from '../money/decimal'
import { marginOf } from './margin'

/**
 * The FX snapshot a quotation is priced on (ADR-18) and what a later rate does to it (board 161, ops.fx.reprice.
 * check). Rates are AED per unit. A rate that moved more than `fx.repricePct` (2%, Settings) for a currency the
 * quotation's costs are in raises the "FX moved" card; the effect shows the landed change and the margin the
 * current prices would leave.
 */
export interface FxSnapshot {
  rates: Record<string, DecimalString>
  rateDate: string
  source: 'CBUAE'
}

export function snapshotRates(
  rates: readonly { currency: string; aedPerUnit: DecimalString }[],
  rateDate: string
): FxSnapshot {
  const out: Record<string, DecimalString> = { AED: '1.0000' }
  for (const r of rates) out[r.currency] = toDecimalString(r.aedPerUnit)
  return { rates: out, rateDate, source: 'CBUAE' }
}

export interface RepriceLine {
  /** The currency the supplier priced in. */
  currency: string
  /** The goods value in AED at the snapshot rate (the part that moves with FX). */
  baseAed: DecimalString
  landedAed: DecimalString
  sellAed: DecimalString
}

export interface RepriceEffect {
  moves: { currency: string; from: DecimalString; to: DecimalString; pct: DecimalString }[]
  landedBeforeAed: DecimalString
  landedAfterAed: DecimalString
  landedDeltaAed: DecimalString
  marginBeforePct: DecimalString | null
  marginAfterPct: DecimalString | null
  /** Some cost currency moved by more than repricePct. */
  exceeds: boolean
}

export function repriceEffect(
  snapshot: FxSnapshot,
  now: Record<string, DecimalString>,
  lines: readonly RepriceLine[],
  repricePct: number
): RepriceEffect {
  const currencies = [...new Set(lines.map((l) => l.currency))].filter((c) => c !== 'AED')
  const moves = currencies.flatMap((c) => {
    const from = snapshot.rates[c]
    const to = now[c]
    if (!from || !to) return []
    return [{ currency: c, from, to, pct: toDecimalString(div(mul(sub(to, from), '100'), from)) }]
  })
  const factor = new Map(moves.map((m) => [m.currency, m]))
  let before: Fixed = 0n
  let after: Fixed = 0n
  let sell: Fixed = 0n
  for (const l of lines) {
    before = add(before, l.landedAed)
    sell = add(sell, l.sellAed)
    const m = factor.get(l.currency)
    const moved = m ? sub(div(mul(l.baseAed, m.to), m.from), l.baseAed) : 0n
    after = add(after, add(l.landedAed, moved))
  }
  const has = compare(sell, '0') > 0
  return {
    moves,
    landedBeforeAed: toDecimalString(before, 2),
    landedAfterAed: toDecimalString(after, 2),
    landedDeltaAed: toDecimalString(sub(after, before), 2),
    marginBeforePct: has ? marginOf(sell, before) : null,
    marginAfterPct: has ? marginOf(sell, after) : null,
    exceeds: moves.some((m) => {
      const a = m.pct.startsWith('-') ? m.pct.slice(1) : m.pct
      return compare(a, String(repricePct)) > 0
    }),
  }
}
