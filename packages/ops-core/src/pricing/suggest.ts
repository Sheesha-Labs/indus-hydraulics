import { compare, parseDecimal, toDecimalString, type DecimalString } from '../money/decimal'
import { sellFromMargin } from './margin'

/**
 * The suggested margin for one line (board 154, #19): Krishan's own history first. Quotes in the same value band
 * for this client and category, then the category across clients, then the category's default, then the global
 * default. Won quotes weigh double. The result is never below the hard minimum (the Assistant never proposes below
 * 5%: P00, C12) and is flagged below the floor when it is under it; only a person prices below the floor.
 *
 * The value bands are structure, not commercial values: where a quote's line value falls decides which history is
 * comparable. MIN_SAMPLE is how many quotes make a band's average worth using.
 */
export const VALUE_BANDS_AED = [0, 2_500, 10_000, 25_000, 100_000] as const
const MIN_SAMPLE = 3
const WON_WEIGHT = 2

export type SuggestBasis =
  'client_category_band' | 'category_band' | 'category_default' | 'global_default'
export type SuggestFlag = 'below_floor' | 'clamped_to_hard_min' | 'last_price_lower'

export interface MarginHistoryRow {
  marginPct: DecimalString
  won: boolean
  clientId: string | null
  tradeId: string | null
  valueAed: DecimalString
  date: string
}

export interface LastPrice {
  unitPrice: DecimalString
  currency: string
  date: string
  outcome: 'won' | 'lost' | 'open'
  ref?: string | null
}

export interface SuggestInput {
  history: readonly MarginHistoryRow[]
  clientId: string | null
  tradeId: string | null
  lineValueAed: DecimalString
  categoryDefaultPct?: number | null
  globalDefaultPct: number
  lastPriceToClient?: LastPrice | null
  /** The landed unit cost in the last price's currency; with it, a last price below today's sell is flagged. */
  landedUnitInLastCurrency?: DecimalString | null
  floorPct: number
  hardMinPct: number
}

export interface Suggestion {
  pct: DecimalString
  basis: SuggestBasis
  evidence: {
    quotes: number
    won: number
    avgPct: DecimalString | null
    band: [number, number] | null
  }
  /** The value band of the line, e.g. [10000, 25000] (AED); null upper = open. */
  valueBand: [number, number | null]
  flags: SuggestFlag[]
}

export function valueBand(valueAed: DecimalString): [number, number | null] {
  const v = Number(valueAed)
  let lo = 0
  for (const b of VALUE_BANDS_AED) if (v >= b) lo = b
  const i = VALUE_BANDS_AED.indexOf(lo as (typeof VALUE_BANDS_AED)[number])
  return [lo, VALUE_BANDS_AED[i + 1] ?? null]
}

const inBand = (band: [number, number | null], v: DecimalString) => {
  const n = Number(v)
  return n >= band[0] && (band[1] === null || n < band[1])
}

function weighted(rows: readonly MarginHistoryRow[]) {
  let sum = 0
  let w = 0
  for (const r of rows) {
    const k = r.won ? WON_WEIGHT : 1
    sum += Number(r.marginPct) * k
    w += k
  }
  const ms = rows.map((r) => Number(r.marginPct))
  return {
    avg: w ? sum / w : null,
    quotes: rows.length,
    won: rows.filter((r) => r.won).length,
    band: ms.length ? ([Math.min(...ms), Math.max(...ms)] as [number, number]) : null,
  }
}

/** One decimal place, as Pricing shows margins. */
const oneDp = (n: number) => toDecimalString(String(Math.round(n * 10) / 10), 1)

export function suggestMargin(i: SuggestInput): Suggestion {
  const band = valueBand(i.lineValueAed)
  const sameTrade = i.history.filter((h) => i.tradeId !== null && h.tradeId === i.tradeId)
  const banded = sameTrade.filter((h) => inBand(band, h.valueAed))
  const clientBanded = banded.filter((h) => i.clientId !== null && h.clientId === i.clientId)

  let basis: SuggestBasis
  let stats = weighted([])
  let raw: number
  if (clientBanded.length >= MIN_SAMPLE) {
    basis = 'client_category_band'
    stats = weighted(clientBanded)
    raw = stats.avg!
  } else if (banded.length >= MIN_SAMPLE) {
    basis = 'category_band'
    stats = weighted(banded)
    raw = stats.avg!
  } else if (i.categoryDefaultPct !== undefined && i.categoryDefaultPct !== null) {
    basis = 'category_default'
    raw = i.categoryDefaultPct
  } else {
    basis = 'global_default'
    raw = i.globalDefaultPct
  }

  const flags: SuggestFlag[] = []
  let pct = raw
  if (pct < i.hardMinPct) {
    pct = i.hardMinPct
    flags.push('clamped_to_hard_min')
  }
  if (pct < i.floorPct) flags.push('below_floor')
  const pctStr = oneDp(pct)
  if (i.lastPriceToClient && i.landedUnitInLastCurrency) {
    const sell = sellFromMargin(i.landedUnitInLastCurrency, pctStr)
    if (compare(parseDecimal(i.lastPriceToClient.unitPrice), parseDecimal(sell)) < 0)
      flags.push('last_price_lower')
  }
  return {
    pct: pctStr,
    basis,
    evidence: {
      quotes: stats.quotes,
      won: stats.won,
      avgPct: stats.avg === null ? null : oneDp(stats.avg),
      band: stats.band,
    },
    valueBand: band,
    flags,
  }
}
