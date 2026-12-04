import { factMoney, type Fact, type FactValue } from './facts'
import { PIPELINE_COLUMNS, PIPELINE_COLUMN_LABEL, type PipelineColumn } from './probabilities'

/**
 * Board 55's figures (S33-T04). Averages are ratios of sums (Σ gross profit ÷ Σ sell), never a mean of
 * percentages; probabilities come from settings (the view applies them). Pure.
 */
export interface PipelineRowLike {
  column: PipelineColumn
  value: number
  weighted: number
  stageProbabilityPct: number | null
  quotationProbabilityPct: number | null
  /** YYYY-MM-01 or null. */
  expectedPoMonth: string | null
  quotedAwaitingPo: boolean
}

export interface MarginMonthLike {
  month: string
  sell: number
  grossProfit: number
}

export const weighted = (value: number, pct: number): number => Math.round(value * pct) / 100

export interface StageRow {
  column: PipelineColumn
  label: string
  count: number
  openValue: number
  weightedValue: number
  probabilityPct: number | null
}

/** `probabilities` (reports.stage_probabilities) labels a stage even when it holds no enquiry. */
export function stageRows(
  rows: readonly PipelineRowLike[],
  probabilities: Partial<Record<PipelineColumn, number>> = {}
): StageRow[] {
  return PIPELINE_COLUMNS.map((column) => {
    const rs = rows.filter((r) => r.column === column)
    return {
      column,
      label: PIPELINE_COLUMN_LABEL[column],
      count: rs.length,
      openValue: rs.reduce((s, r) => s + r.value, 0),
      weightedValue: rs.reduce((s, r) => s + r.weighted, 0),
      probabilityPct:
        probabilities[column] ??
        rs.find((r) => r.stageProbabilityPct !== null)?.stageProbabilityPct ??
        null,
    }
  })
}

/** "2026-12" from YYYY-MM-DD. */
const ym = (d: string) => d.slice(0, 7)

/** The next `months` months from the current one, then a "No month set" row. */
export function forecastByMonth(
  rows: readonly PipelineRowLike[],
  currentMonth: string,
  months = 4
): Array<{ month: string | null; weighted: number; open: number }> {
  const [y, m] = currentMonth.split('-').map(Number) as [number, number]
  const keys = Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 + i, 1))
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
  })
  const out: Array<{ month: string | null; weighted: number; open: number }> = keys.map((k) => ({
    month: k,
    weighted: 0,
    open: 0,
  }))
  const none = { month: null, weighted: 0, open: 0 }
  for (const r of rows) {
    const k = r.expectedPoMonth ? ym(r.expectedPoMonth) : null
    const slot = k ? out.find((o) => o.month === k) : none
    if (!slot) continue
    slot.weighted += r.weighted
    slot.open += r.value
  }
  return none.open > 0 ? [...out, none] : out
}

export function averageMargin(
  rows: ReadonlyArray<{ sell: number; grossProfit: number }>
): number | null {
  const sell = rows.reduce((s, r) => s + r.sell, 0)
  return sell > 0
    ? Math.round((rows.reduce((s, r) => s + r.grossProfit, 0) / sell) * 1000) / 10
    : null
}

/** Twelve months ending with `currentMonth`, each its average margin or null (a break in the line). */
export function trend12(
  months: readonly MarginMonthLike[],
  currentMonth: string
): Array<{ month: string; marginPct: number | null }> {
  const [y, m] = currentMonth.split('-').map(Number) as [number, number]
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 12 + i, 1))
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
    const row = months.filter((x) => ym(x.month) === key)
    return { month: key, marginPct: row.length ? averageMargin(row) : null }
  })
}

const pct1 = (n: number) => `${n.toFixed(1)}%`
const v = (key: string, value: number, display: string): FactValue => ({ key, value, display })

/** Pipeline and margin facts; margin facts only when the viewer may see margins. */
export function buildPipelineFacts(i: {
  rows: readonly PipelineRowLike[]
  currency: string
  margins: {
    trades: ReadonlyArray<{ name: string; sell: number; grossProfit: number }>
    belowFloorThisQuarter: number
    floorPct: number
    periodMarginPct: number | null
  } | null
}): Fact[] {
  const facts: Fact[] = []
  if (!i.rows.length) return facts
  const open = i.rows.reduce((s, r) => s + r.value, 0)
  const w = i.rows.reduce((s, r) => s + r.weighted, 0)
  facts.push({
    id: 'pipeline.open',
    text: `${i.rows.length} open enquiries hold ${factMoney(i.currency, open)}, ${factMoney(i.currency, w)} weighted by stage probability`,
    values: [
      v('count', i.rows.length, String(i.rows.length)),
      v('open', open, factMoney(i.currency, open)),
      v('weighted', w, factMoney(i.currency, w)),
    ],
    weight: 3,
  })
  const own = i.rows.filter((r) => r.quotationProbabilityPct !== null).length
  if (own)
    facts.push({
      id: 'pipeline.own_probability',
      text: `${own} enquir${own === 1 ? 'y uses its' : 'ies use their'} own probability`,
      values: [v('count', own, String(own))],
      weight: 1,
    })
  const top = stageRows(i.rows).sort((a, b) => b.weightedValue - a.weightedValue)[0]
  if (top && top.weightedValue > 0)
    facts.push({
      id: 'stage.top_weighted',
      text: `${top.label} holds the most weighted value: ${factMoney(i.currency, top.weightedValue)} across ${top.count} enquiries`,
      values: [
        v('weighted', top.weightedValue, factMoney(i.currency, top.weightedValue)),
        v('count', top.count, String(top.count)),
      ],
      weight: 2,
    })
  if (i.margins) {
    if (i.margins.periodMarginPct !== null)
      facts.push({
        id: 'margin.average',
        text: `The average margin on quotations sent is ${pct1(i.margins.periodMarginPct)} against a floor of ${pct1(i.margins.floorPct)}`,
        values: [
          v('pct', i.margins.periodMarginPct, pct1(i.margins.periodMarginPct)),
          v('floor', i.margins.floorPct, pct1(i.margins.floorPct)),
        ],
        weight: 3,
      })
    const cats = i.margins.trades
      .filter((t) => t.sell > 0)
      .map((t) => ({ ...t, pct: Math.round((t.grossProfit / t.sell) * 1000) / 10 }))
      .sort((a, b) => a.pct - b.pct)
    const low = cats[0]
    if (low)
      facts.push({
        id: 'category.lowest_margin',
        text: `${low.name} has the lowest quoted margin: ${pct1(low.pct)}, ${low.pct < i.margins.floorPct ? 'under' : 'above'} the ${pct1(i.margins.floorPct)} floor`,
        values: [
          v('pct', low.pct, pct1(low.pct)),
          v('floor', i.margins.floorPct, pct1(i.margins.floorPct)),
        ],
        weight: 5,
      })
    const high = cats[cats.length - 1]
    if (high && high !== low)
      facts.push({
        id: 'category.highest_margin',
        text: `${high.name} has the highest quoted margin: ${pct1(high.pct)}`,
        values: [v('pct', high.pct, pct1(high.pct))],
        weight: 2,
      })
    facts.push({
      id: 'margin.below_floor_quarter',
      text: `${i.margins.belowFloorThisQuarter} quotation${i.margins.belowFloorThisQuarter === 1 ? ' was' : 's were'} approved below the floor this quarter`,
      values: [
        v('count', i.margins.belowFloorThisQuarter, String(i.margins.belowFloorThisQuarter)),
      ],
      weight: i.margins.belowFloorThisQuarter ? 4 : 1,
    })
  }
  return facts
}
