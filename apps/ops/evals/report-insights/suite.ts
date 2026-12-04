import {
  buildWinLossFacts,
  verifyInsight,
  type Fact,
  type WinLossFactRow,
  type WinLossFactTrade,
} from '@indus/ops-core'
import {
  insightsSchema,
  insightsUser,
  PROMPT_VERSION,
  SYSTEM_PARTS,
  type InsightsModelOut,
} from '../../src/server/assistant/prompts/report-insights.v1'
import type { ActionAi } from '../../src/server/assistant/types'

/**
 * The report_insights suite (S33-T03): 15 synthetic win/loss periods with neutral categories, built into facts by
 * the real code, narrated by the real prompt. Scored on number fidelity (every insight passes verifyInsight: 100%
 * required), no stock wording, and at least one insight per set. Run by hand, never in CI:
 *
 *   bun run --filter @indus/ops eval -- --suite report-insights
 */
export { PROMPT_VERSION as REPORT_INSIGHTS_PROMPT }

const CATS = [
  'Valves',
  'Hoses and fittings',
  'Pumps',
  'Instrumentation',
  'Seals and gaskets',
  'Bearings',
]
const REASONS = [
  'price',
  'lead_time',
  'went_direct_to_oem',
  'specification',
  'no_decision',
  'cancelled',
] as const

/** A small deterministic generator so every run sees the same 15 periods. */
function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648
    return s / 2147483648
  }
}

function period(seed: number): {
  rows: WinLossFactRow[]
  trades: WinLossFactTrade[]
  masked: boolean
} {
  const r = rng(seed)
  const n = 8 + Math.floor(r() * 40)
  const rows: WinLossFactRow[] = []
  const trades = new Map<string, WinLossFactTrade>()
  for (let i = 0; i < n; i += 1) {
    const x = r()
    const outcome = x < 0.33 ? 'won' : x < 0.7 ? 'lost' : x < 0.9 ? 'lapsed' : 'open'
    const value = Math.round(2_000 + r() * 120_000)
    const lostReason =
      outcome === 'lost' ? REASONS[Math.floor(r() * (seed % 3 === 0 ? 2 : REASONS.length))]! : null
    const winning =
      outcome === 'lost' && lostReason === 'price' && r() < 0.7
        ? Math.round(value * (0.8 + r() * 0.15))
        : null
    const cat = CATS[Math.floor(r() * CATS.length)]!
    rows.push({
      outcome,
      lostReason,
      daysToQuote: Math.round((1 + r() * 7) * 10) / 10,
      ourTotal: value,
      winning,
      priceGapPct: winning !== null ? Math.round(((winning - value) / value) * 10000) / 100 : null,
      landed: Math.round(value * (0.75 + r() * 0.2)),
      tradeId: cat,
      value,
    })
    const k = `${cat}:${outcome}`
    const t = trades.get(k) ?? { tradeId: cat, tradeName: cat, outcome, enquiries: 0, sell: 0 }
    t.enquiries += 1
    t.sell += value
    trades.set(k, t)
  }
  return { rows, trades: [...trades.values()], masked: seed % 4 === 0 }
}

export async function runReportInsightsSuite(ai: ActionAi) {
  const failures: Array<{ id: string; what: string }> = []
  let insights = 0
  let kept = 0
  for (let seed = 1; seed <= 15; seed += 1) {
    const p = period(seed)
    const facts: Fact[] = buildWinLossFacts({
      rows: p.masked ? p.rows.map((x) => ({ ...x, landed: null })) : p.rows,
      trades: p.trades,
      currency: 'USD',
      marginsVisible: !p.masked,
    })
    const res = await ai.call({
      route: 'draft',
      effort: 'low',
      purpose: 'summarise',
      system: SYSTEM_PARTS,
      user: insightsUser({ report: 'winloss', period: '12m', facts }),
      zod: insightsSchema,
      maxTokens: 600,
      promptVersion: PROMPT_VERSION,
    })
    if (!res.ok) {
      failures.push({ id: `set ${seed}`, what: `call ${res.reason}` })
      continue
    }
    const out = res.value as InsightsModelOut
    if (!out.insights.length) failures.push({ id: `set ${seed}`, what: 'no insight' })
    for (const [k, i] of out.insights.entries()) {
      insights += 1
      const v = verifyInsight(i, facts, { masked: p.masked, deniedNames: [] })
      if (v.ok) kept += 1
      else failures.push({ id: `set ${seed} #${k + 1}`, what: `${v.reason}: ${i.text}` })
    }
  }
  return {
    cases: 15,
    insights,
    kept,
    fidelityPct: insights ? Math.round((kept / insights) * 1000) / 10 : 0,
    passes: failures.length === 0,
    failures,
  }
}
