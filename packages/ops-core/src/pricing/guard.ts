import {
  add,
  compare,
  div,
  formatDecimal,
  mul,
  sub,
  toDecimalString,
  type DecimalString,
} from '../money/decimal'
import { marginOf } from './margin'
import { roundSell } from './round'
import type { RoundingRule } from './settings'

/**
 * The price guard (board 155, #19's checks). Every check is clear or a warning; warnings never block, the Owner
 * approves with them visible. A comparison with another client's price is internal only: the check is marked so
 * and never reaches client output or a Helper without margins. Thresholds come from Settings.
 */
export interface GuardLine {
  lineNo: number
  partKey: string | null
  unitSell: DecimalString
  currency: string
}

export interface PricePoint {
  partKey: string
  unitPrice: DecimalString
  currency: string
  date: string
  /** The quotation it came from, e.g. "INDUS/Q26412", for Why?. */
  ref: string | null
  outcome?: 'won' | 'lost' | 'open'
}

export interface GuardInput {
  lines: readonly GuardLine[]
  historySameClient: readonly PricePoint[]
  historyOtherClients: readonly PricePoint[]
  supplierValidity: readonly { lineNo: number; validUntil: string; ref?: string | null }[]
  quotationValidUntil: string | null
  clientDecisionDate?: string | null
  heardWinningPrice?: readonly {
    lineNo: number
    price: DecimalString
    currency: string
    ref?: string | null
  }[]
  thresholdPct: number
  lastPriceWarnPct: number
}

export type GuardKey =
  'last_price_client' | 'other_clients' | 'history_jump' | 'supplier_validity' | 'lost_to_cheaper'

export interface GuardCheck {
  key: GuardKey
  lineNo?: number
  mark: 'ok' | 'warn'
  text: string
  deltaPct?: DecimalString
  /** Source refs for Why? (earlier quotations, supplier quote refs). */
  evidence: string[]
  internalOnly?: boolean
}

export interface GuardResult {
  checks: GuardCheck[]
  warnings: number
}

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' })
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const ymd = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`)
const days = (a: string, b: string) =>
  Math.round((ymd(b).getTime() - ymd(a).getTime()) / 86_400_000)
const money = (v: DecimalString) => formatDecimal(v, 2).digits

/** (now − then) / then in percent, 4 dp. */
export function deltaPct(now: DecimalString, then: DecimalString): DecimalString {
  return toDecimalString(div(mul(sub(now, then), '100'), then))
}

/** "+3.7%" / "−1.2%" / "0%". */
export function signedPct(d: DecimalString): string {
  const v = toDecimalString(d, 1)
  const n = Number(v)
  if (n === 0) return '0%'
  return `${n > 0 ? '+' : '−'}${v.replace('-', '').replace(/\.0$/, '')}%`
}

const abs = (d: DecimalString) => (d.startsWith('-') ? d.slice(1) : d)
const over = (d: DecimalString, pct: number) => compare(abs(d), String(pct)) > 0

function latest(points: readonly PricePoint[], partKey: string | null, currency: string) {
  if (!partKey) return null
  return (
    points
      .filter((p) => p.partKey === partKey && p.currency === currency)
      .sort((a, b) => (a.date < b.date ? 1 : -1))[0] ?? null
  )
}

/** The median of the prices for one part in one currency, or null. */
export function historyMedian(
  points: readonly PricePoint[],
  partKey: string | null,
  currency: string
): DecimalString | null {
  if (!partKey) return null
  const v = points
    .filter((p) => p.partKey === partKey && p.currency === currency)
    .map((p) => p.unitPrice)
    .sort((a, b) => compare(a, b))
  if (!v.length) return null
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? toDecimalString(v[m]!) : toDecimalString(div(add(v[m - 1]!, v[m]!), '2'))
}

export function runPriceGuard(i: GuardInput): GuardResult {
  const checks: GuardCheck[] = []
  const allHistory = [...i.historySameClient, ...i.historyOtherClients]

  for (const l of i.lines) {
    const last = latest(i.historySameClient, l.partKey, l.currency)
    if (last) {
      const d = deltaPct(l.unitSell, last.unitPrice)
      const warn = over(d, i.lastPriceWarnPct)
      checks.push({
        key: 'last_price_client',
        lineNo: l.lineNo,
        mark: warn ? 'warn' : 'ok',
        text: `Last price to this client: line ${l.lineNo} was ${l.currency} ${money(last.unitPrice)} in ${MONTH.format(ymd(last.date))}, now ${money(l.unitSell)} (${signedPct(d)})`,
        deltaPct: d,
        evidence: last.ref ? [last.ref] : [],
      })
    }
    const other = latest(i.historyOtherClients, l.partKey, l.currency)
    if (other) {
      const d = deltaPct(l.unitSell, other.unitPrice)
      const warn = over(d, i.lastPriceWarnPct)
      checks.push({
        key: 'other_clients',
        lineNo: l.lineNo,
        mark: warn ? 'warn' : 'ok',
        text: warn
          ? `Line ${l.lineNo} is ${signedPct(d)} against the price quoted to another client`
          : `Line ${l.lineNo} is within ${i.lastPriceWarnPct}% of the price quoted to another client`,
        deltaPct: d,
        evidence: other.ref ? [other.ref] : [],
        internalOnly: true,
      })
    }
  }

  // Jump against all history: each line beyond ±threshold warns; otherwise one clear line with the largest move.
  let largest: { lineNo: number; d: DecimalString; ref: string[] } | null = null
  for (const l of i.lines) {
    const med = historyMedian(allHistory, l.partKey, l.currency)
    if (!med || compare(med, '0') <= 0) continue
    const d = deltaPct(l.unitSell, med)
    const refs = allHistory
      .filter((p) => p.partKey === l.partKey && p.currency === l.currency && p.ref)
      .map((p) => p.ref!)
    if (over(d, i.thresholdPct))
      checks.push({
        key: 'history_jump',
        lineNo: l.lineNo,
        mark: 'warn',
        text: `Line ${l.lineNo} is ${signedPct(d)} against its price history (beyond ±${i.thresholdPct}%)`,
        deltaPct: d,
        evidence: refs,
        internalOnly: true,
      })
    if (!largest || compare(abs(d), abs(largest.d)) > 0)
      largest = { lineNo: l.lineNo, d, ref: refs }
  }
  if (largest && !checks.some((c) => c.key === 'history_jump'))
    checks.push({
      key: 'history_jump',
      lineNo: largest.lineNo,
      mark: 'ok',
      text: `No unusual jump against history: largest ${signedPct(largest.d)} (line ${largest.lineNo}) within ±${i.thresholdPct}%`,
      deltaPct: largest.d,
      evidence: largest.ref,
      internalOnly: true,
    })

  // Supplier prices that lapse before our validity (or before the client decides).
  const until = [i.quotationValidUntil, i.clientDecisionDate]
    .filter((x): x is string => !!x)
    .sort()
    .pop()
  if (until) {
    const lapsing = i.supplierValidity.filter((s) => s.validUntil < until)
    if (lapsing.length) {
      const early = Math.max(...lapsing.map((s) => days(s.validUntil, until)))
      const nos = [...new Set(lapsing.map((s) => s.lineNo))].sort((a, b) => a - b)
      checks.push({
        key: 'supplier_validity',
        mark: 'warn',
        text: `${nos.length} supplier price${nos.length === 1 ? ' lapses' : 's lapse'} before ${DAY.format(ymd(until))} (up to ${early} day${early === 1 ? '' : 's'} early): line${nos.length === 1 ? '' : 's'} ${nos.join(', ')}`,
        evidence: [...new Set(lapsing.map((s) => s.ref).filter((r): r is string => !!r))],
        internalOnly: true,
      })
    } else if (i.supplierValidity.length)
      checks.push({
        key: 'supplier_validity',
        mark: 'ok',
        text: `Every supplier price is valid until ${DAY.format(ymd(until))} or later`,
        evidence: [],
        internalOnly: true,
      })
  }

  for (const h of i.heardWinningPrice ?? []) {
    const l = i.lines.find((x) => x.lineNo === h.lineNo && x.currency === h.currency)
    if (!l) continue
    const d = deltaPct(l.unitSell, h.price)
    if (compare(l.unitSell, h.price) > 0)
      checks.push({
        key: 'lost_to_cheaper',
        lineNo: l.lineNo,
        mark: 'warn',
        text: `Line ${l.lineNo} was lost before to ${l.currency} ${money(h.price)}; now ${money(l.unitSell)} (${signedPct(d)})`,
        deltaPct: d,
        evidence: h.ref ? [h.ref] : [],
        internalOnly: true,
      })
  }

  return { checks, warnings: checks.filter((c) => c.mark === 'warn').length }
}

/**
 * Board 155's option "Lower line 8 to 3,750 (margin 13%)": the line with the largest jump moved to its history
 * median, rounded by the quotation's rule, with the margin that leaves on its landed unit.
 */
export function lowerToHistory(
  median: DecimalString,
  landedUnit: DecimalString,
  rule: RoundingRule | null
): { rate: DecimalString; marginPct: DecimalString } {
  const rate = roundSell(median, rule).value
  return { rate, marginPct: marginOf(rate, landedUnit) }
}
