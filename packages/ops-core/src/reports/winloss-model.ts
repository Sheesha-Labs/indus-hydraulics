import { LOST_REASON_LABEL } from '../close/loss-gap'
import { median } from '../suppliers/stats'
import type { WinLossFactRow, WinLossFactTrade } from './facts'

/** Board 54's figures from the win/loss rows (S33-T03). Ratios are of sums, never means of percentages. Pure. */
export interface WinLossRowWithClient extends WinLossFactRow {
  clientId: string | null
  clientName: string | null
}

export interface WinLossKpis {
  decided: number
  won: number
  lost: number
  lapsed: number
  winRatePct: number | null
  wonValue: number
  decidedValue: number
  valueRatePct: number | null
  avgGapPct: number | null
  gapCount: number
  medianDays: number | null
  medianWon: number | null
  medianLost: number | null
}

const r1 = (n: number) => Math.round(n * 10) / 10
const days = (rows: readonly WinLossFactRow[]) =>
  rows.map((r) => r.daysToQuote).filter((x): x is number => x !== null)

export function winLossKpis(rows: readonly WinLossFactRow[]): WinLossKpis {
  const decided = rows.filter((r) => r.outcome !== 'open')
  const won = decided.filter((r) => r.outcome === 'won')
  const lost = decided.filter((r) => r.outcome === 'lost')
  const wonValue = won.reduce((s, r) => s + (r.value ?? 0), 0)
  const decidedValue = decided.reduce((s, r) => s + (r.value ?? 0), 0)
  const gaps = lost.filter((r) => r.priceGapPct !== null).map((r) => r.priceGapPct!)
  const m = (xs: number[]) => {
    const v = median(xs)
    return v === null ? null : r1(v)
  }
  return {
    decided: decided.length,
    won: won.length,
    lost: lost.length,
    lapsed: decided.length - won.length - lost.length,
    winRatePct: decided.length ? r1((won.length / decided.length) * 100) : null,
    wonValue,
    decidedValue,
    valueRatePct: decidedValue > 0 ? r1((wonValue / decidedValue) * 100) : null,
    avgGapPct: gaps.length ? r1(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null,
    gapCount: gaps.length,
    medianDays: m(days(decided)),
    medianWon: m(days(won)),
    medianLost: m(days(lost)),
  }
}

/** Lost reasons in the board's order, zeros kept so the bars line up period to period. */
export function lossReasons(
  rows: readonly WinLossFactRow[]
): Array<{ key: string; label: string; count: number }> {
  const order = [
    'price',
    'lead_time',
    'went_direct_to_oem',
    'specification',
    'no_decision',
    'cancelled',
    'other',
  ] as const
  const n = new Map<string, number>()
  for (const r of rows)
    if (r.outcome === 'lost')
      n.set(r.lostReason ?? 'other', (n.get(r.lostReason ?? 'other') ?? 0) + 1)
  return order
    .filter((k) => k !== 'other' || (n.get('other') ?? 0) > 0)
    .map((k) => ({ key: k, label: LOST_REASON_LABEL[k], count: n.get(k) ?? 0 }))
}

export interface WinLossCategoryRow {
  tradeId: string
  name: string
  quotes: number
  won: number
  decided: number
  winRatePct: number | null
  wonValue: number
}

/** By category: quotes sent (every outcome), win rate of decided, won value; most quotes first. */
export function categoryRows(trades: readonly WinLossFactTrade[]): WinLossCategoryRow[] {
  const m = new Map<string, WinLossCategoryRow>()
  for (const t of trades) {
    if (!t.tradeId) continue
    const c = m.get(t.tradeId) ?? {
      tradeId: t.tradeId,
      name: t.tradeName ?? 'Uncategorised',
      quotes: 0,
      won: 0,
      decided: 0,
      winRatePct: null,
      wonValue: 0,
    }
    c.quotes += t.enquiries
    if (t.outcome !== 'open') c.decided += t.enquiries
    if (t.outcome === 'won') {
      c.won += t.enquiries
      c.wonValue += t.sell
    }
    m.set(t.tradeId, c)
  }
  return [...m.values()]
    .map((c) => ({ ...c, winRatePct: c.decided ? r1((c.won / c.decided) * 100) : null }))
    .sort((a, b) => b.quotes - a.quotes || a.name.localeCompare(b.name))
}

export interface WinLossClientRow {
  clientId: string
  name: string
  quoted: number
  won: number
  winRatePct: number | null
  wonValue: number
  quotedValue: number
  mainLossReason: string
}

/** By client: top `limit` by quoted value; the main loss reason is the commonest, else "Open" or "—". */
export function clientRows(rows: readonly WinLossRowWithClient[], limit = 10): WinLossClientRow[] {
  const m = new Map<string, { name: string; rows: WinLossRowWithClient[] }>()
  for (const r of rows) {
    if (!r.clientId) continue
    const e = m.get(r.clientId) ?? { name: r.clientName ?? '—', rows: [] }
    e.rows.push(r)
    m.set(r.clientId, e)
  }
  return [...m]
    .map(([clientId, e]) => {
      const decided = e.rows.filter((r) => r.outcome !== 'open')
      const won = decided.filter((r) => r.outcome === 'won')
      const reasons = new Map<string, number>()
      for (const r of e.rows)
        if (r.outcome === 'lost')
          reasons.set(r.lostReason ?? 'other', (reasons.get(r.lostReason ?? 'other') ?? 0) + 1)
      const top = [...reasons].sort((a, b) => b[1] - a[1])[0]?.[0]
      return {
        clientId,
        name: e.name,
        quoted: e.rows.length,
        won: won.length,
        winRatePct: decided.length ? r1((won.length / decided.length) * 100) : null,
        wonValue: won.reduce((s, r) => s + (r.value ?? 0), 0),
        quotedValue: e.rows.reduce((s, r) => s + (r.value ?? 0), 0),
        mainLossReason: top
          ? (LOST_REASON_LABEL[top as keyof typeof LOST_REASON_LABEL] ?? top)
          : e.rows.some((r) => r.outcome === 'open')
            ? 'Open'
            : '—',
      }
    })
    .sort((a, b) => b.quotedValue - a.quotedValue)
    .slice(0, limit)
}
