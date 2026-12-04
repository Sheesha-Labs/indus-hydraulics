/**
 * Report facts (S33-T03/T04): every number an insight may mention is computed here, in code, with a stable id, a
 * plain sentence and its values. The model only narrates and combines these; insight-verify.ts refuses any number
 * that is not in a cited fact. Facts never carry supplier or client names, and cost-derived facts exist only for a
 * viewer who may see margins.
 */
import { LOST_REASON_LABEL } from '../close/loss-gap'
import { median } from '../suppliers/stats'
import type { Outcome } from './outcomes'

export interface FactValue {
  key: string
  value: number
  display: string
}

export interface Fact {
  /** Stable, e.g. "loss.price.count". */
  id: string
  text: string
  values: FactValue[]
  /** Where the fact's records are listed. */
  drill?: { label: string; href: string }
  /** Significance for the facts-only fallback (higher first). */
  weight: number
}

export interface WinLossFactRow {
  outcome: Outcome
  lostReason: string | null
  daysToQuote: number | null
  ourTotal: number | null
  winning: number | null
  priceGapPct: number | null
  /** Null for a masked viewer. */
  landed: number | null
  tradeId: string | null
  value: number | null
}

export interface WinLossFactTrade {
  tradeId: string | null
  tradeName: string | null
  outcome: Outcome
  enquiries: number
  sell: number
}

const pct0 = (n: number) => `${Math.round(n)}%`
const pct1 = (n: number) => `${n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}%`
const r1 = (n: number) => Math.round(n * 10) / 10

/** "USD 312k", "USD 1.28m", "USD 9,400". */
export function factMoney(ccy: string, n: number): string {
  const a = Math.abs(n)
  const s = n < 0 ? '−' : ''
  if (a >= 1_000_000) return `${ccy} ${s}${(a / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}m`
  if (a >= 10_000) return `${ccy} ${s}${Math.round(a / 1000)}k`
  return `${ccy} ${s}${Math.round(a).toLocaleString('en-US')}`
}

const v = (key: string, value: number, display: string): FactValue => ({ key, value, display })

/** Win and loss facts for one period and scope. */
export function buildWinLossFacts(i: {
  rows: readonly WinLossFactRow[]
  trades: readonly WinLossFactTrade[]
  currency: string
  marginsVisible: boolean
  /** Fewest decided quotations a category needs before its win rate is a fact. */
  minPerCategory?: number
}): Fact[] {
  const facts: Fact[] = []
  const decided = i.rows.filter((r) => r.outcome !== 'open')
  const won = decided.filter((r) => r.outcome === 'won')
  const lost = decided.filter((r) => r.outcome === 'lost')
  const lapsed = decided.filter((r) => r.outcome === 'lapsed')
  // Nothing decided: nothing to narrate (no model call, no note).
  if (!decided.length) return facts
  facts.push({
    id: 'outcome.counts',
    text: `${decided.length} quotations were decided: ${won.length} won, ${lost.length} lost, ${lapsed.length} lapsed`,
    values: [
      v('decided', decided.length, String(decided.length)),
      v('won', won.length, String(won.length)),
      v('lost', lost.length, String(lost.length)),
      v('lapsed', lapsed.length, String(lapsed.length)),
    ],
    weight: 1,
  })
  if (decided.length) {
    const rate = (won.length / decided.length) * 100
    facts.push({
      id: 'winrate.count',
      text: `The win rate by count is ${pct0(rate)}`,
      values: [v('pct', r1(rate), pct0(rate))],
      weight: 3,
    })
    const wonValue = won.reduce((s, r) => s + (r.value ?? 0), 0)
    const allValue = decided.reduce((s, r) => s + (r.value ?? 0), 0)
    if (allValue > 0) {
      const vr = (wonValue / allValue) * 100
      facts.push({
        id: 'winrate.value',
        text: `Won value is ${pct0(vr)} of decided value (${factMoney(i.currency, wonValue)} of ${factMoney(i.currency, allValue)})`,
        values: [
          v('pct', r1(vr), pct0(vr)),
          v('won', wonValue, factMoney(i.currency, wonValue)),
          v('decided', allValue, factMoney(i.currency, allValue)),
        ],
        weight: 2,
      })
    }
  }
  const reasons = new Map<string, number>()
  for (const r of lost)
    reasons.set(r.lostReason ?? 'other', (reasons.get(r.lostReason ?? 'other') ?? 0) + 1)
  for (const [reason, n] of reasons) {
    const label = (
      LOST_REASON_LABEL[reason as keyof typeof LOST_REASON_LABEL] ?? reason
    ).toLowerCase()
    facts.push({
      id: `loss.${reason}.count`,
      text: `${n} loss${n === 1 ? ' was' : 'es were'} on ${label}`,
      values: [v('count', n, String(n)), v('of', lost.length, String(lost.length))],
      drill: { label: 'Lost enquiries', href: `/enquiries?stage=lost&reason=${reason}` },
      weight: reason === 'price' ? 5 : 2,
    })
  }
  const top = [...reasons].sort((a, b) => b[1] - a[1])[0]
  if (top && lost.length) {
    const share = (top[1] / lost.length) * 100
    facts.push({
      id: 'loss.top',
      text: `The largest loss reason is ${(LOST_REASON_LABEL[top[0] as keyof typeof LOST_REASON_LABEL] ?? top[0]).toLowerCase()}: ${top[1]} of ${lost.length} losses (${pct0(share)})`,
      values: [
        v('count', top[1], String(top[1])),
        v('of', lost.length, String(lost.length)),
        v('pct', r1(share), pct0(share)),
      ],
      weight: 4,
    })
  }
  const gaps = lost.filter((r) => r.priceGapPct !== null)
  if (gaps.length) {
    const avg = gaps.reduce((s, r) => s + r.priceGapPct!, 0) / gaps.length
    facts.push({
      id: 'gap.avg',
      text: `On ${gaps.length} lost enquir${gaps.length === 1 ? 'y' : 'ies'} with a known winning price, the winner was ${pct1(avg)} against our price on average`,
      values: [v('count', gaps.length, String(gaps.length)), v('pct', r1(avg), pct1(avg))],
      weight: 4,
    })
  }
  if (i.marginsVisible) {
    const priceLosses = lost.filter((r) => r.lostReason === 'price' && r.winning !== null)
    const above = priceLosses.filter((r) => r.landed !== null && r.landed > r.winning!)
    if (priceLosses.length)
      facts.push({
        id: 'loss.price.landed_above',
        text: `On ${above.length} of ${priceLosses.length} price losses our landed cost alone was above the winning price`,
        values: [
          v('count', above.length, String(above.length)),
          v('of', priceLosses.length, String(priceLosses.length)),
        ],
        weight: 6,
      })
  }
  // Categories: win rate by count among decided quotations, and won value.
  const min = i.minPerCategory ?? 3
  const byTrade = new Map<string, { name: string; won: number; decided: number; wonSell: number }>()
  for (const t of i.trades) {
    if (!t.tradeId || t.outcome === 'open') continue
    const e = byTrade.get(t.tradeId) ?? {
      name: t.tradeName ?? 'Uncategorised',
      won: 0,
      decided: 0,
      wonSell: 0,
    }
    e.decided += t.enquiries
    if (t.outcome === 'won') {
      e.won += t.enquiries
      e.wonSell += t.sell
    }
    byTrade.set(t.tradeId, e)
  }
  const cats = [...byTrade.values()]
    .filter((c) => c.decided >= min)
    .map((c) => ({ ...c, rate: (c.won / c.decided) * 100 }))
  if (cats.length) {
    const best = [...cats].sort((a, b) => b.rate - a.rate)[0]!
    const worst = [...cats].sort((a, b) => a.rate - b.rate)[0]!
    const most = [...cats].sort((a, b) => b.wonSell - a.wonSell)[0]!
    facts.push({
      id: 'category.best_rate',
      text: `${best.name} has the highest win rate: ${pct0(best.rate)} of ${best.decided} decided`,
      values: [
        v('pct', r1(best.rate), pct0(best.rate)),
        v('decided', best.decided, String(best.decided)),
      ],
      weight: 3,
    })
    if (worst !== best)
      facts.push({
        id: 'category.lowest_rate',
        text: `${worst.name} has the lowest win rate: ${pct0(worst.rate)} of ${worst.decided} decided`,
        values: [
          v('pct', r1(worst.rate), pct0(worst.rate)),
          v('decided', worst.decided, String(worst.decided)),
        ],
        weight: 3,
      })
    facts.push({
      id: 'category.top_value',
      text: `${most.name} brought the most won value: ${factMoney(i.currency, most.wonSell)}`,
      values: [v('won', most.wonSell, factMoney(i.currency, most.wonSell))],
      weight: 2,
    })
  }
  const mw = median(won.map((r) => r.daysToQuote).filter((x): x is number => x !== null))
  const ml = median(lost.map((r) => r.daysToQuote).filter((x): x is number => x !== null))
  if (mw !== null || ml !== null)
    facts.push({
      id: 'time.median',
      text: `Median time to quote: ${mw !== null ? `${r1(mw)} days on won` : 'no won'}, ${ml !== null ? `${r1(ml)} days on lost` : 'no lost'}`,
      values: [
        ...(mw !== null ? [v('won', r1(mw), r1(mw).toFixed(1))] : []),
        ...(ml !== null ? [v('lost', r1(ml), r1(ml).toFixed(1))] : []),
      ],
      weight: 2,
    })
  return facts
}

/** The two most significant facts as plain sentences: the note while insights are being prepared. */
export function fallbackFacts(facts: readonly Fact[], n = 2): string[] {
  return [...facts]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, n)
    .map((f) => `${f.text}.`)
}

/** Stable JSON for the data hash (ids sorted, values as given). */
export function factsKey(facts: readonly Fact[]): string {
  return JSON.stringify(
    [...facts]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((f) => ({ id: f.id, values: f.values.map((x) => [x.key, x.value]) }))
  )
}
