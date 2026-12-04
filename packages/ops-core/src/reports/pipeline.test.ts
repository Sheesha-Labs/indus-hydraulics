import { describe, expect, it } from 'vitest'
import {
  averageMargin,
  buildPipelineFacts,
  forecastByMonth,
  stageRows,
  trend12,
  weighted,
  type PipelineRowLike,
} from './pipeline'

const row = (o: Partial<PipelineRowLike>): PipelineRowLike => ({
  column: 'quoted',
  value: 1000,
  weighted: 550,
  stageProbabilityPct: 55,
  quotationProbabilityPct: null,
  expectedPoMonth: null,
  quotedAwaitingPo: true,
  ...o,
})

describe('pipeline figures', () => {
  it('weights and groups by stage in C7 order', () => {
    expect(weighted(2000, 55)).toBe(1100)
    const s = stageRows([
      row({}),
      row({ column: 'enquiry', value: 200, weighted: 20, stageProbabilityPct: 10 }),
    ])
    expect(
      s.map((x) => [x.label, x.count, x.openValue, x.weightedValue, x.probabilityPct])
    ).toEqual([
      ['Enquiry', 1, 200, 20, 10],
      ['Sourcing', 0, 0, 0, null],
      ['Quotes in', 0, 0, 0, null],
      ['Quoted', 1, 1000, 550, 55],
      ['Negotiation', 0, 0, 0, null],
    ])
  })
  it('forecasts the next four months plus a no-month row', () => {
    const f = forecastByMonth([row({ expectedPoMonth: '2027-01-01' }), row({})], '2026-12')
    expect(f).toEqual([
      { month: '2026-12', weighted: 0, open: 0 },
      { month: '2027-01', weighted: 550, open: 1000 },
      { month: '2027-02', weighted: 0, open: 0 },
      { month: '2027-03', weighted: 0, open: 0 },
      { month: null, weighted: 550, open: 1000 },
    ])
  })
  it('averages as a ratio of sums and leaves gaps in the trend', () => {
    expect(
      averageMargin([
        { sell: 100, grossProfit: 10 },
        { sell: 300, grossProfit: 60 },
      ])
    ).toBe(17.5)
    const t = trend12([{ month: '2026-12-01', sell: 100, grossProfit: 15 }], '2026-12')
    expect(t).toHaveLength(12)
    expect(t[0]).toEqual({ month: '2026-01', marginPct: null })
    expect(t[11]).toEqual({ month: '2026-12', marginPct: 15 })
  })
  it('margin facts only with margins', () => {
    const rows = [row({})]
    expect(buildPipelineFacts({ rows, currency: 'USD', margins: null }).map((f) => f.id)).toEqual([
      'pipeline.open',
      'stage.top_weighted',
    ])
    const f = buildPipelineFacts({
      rows,
      currency: 'USD',
      margins: {
        trades: [
          { name: 'Bearings', sell: 1000, grossProfit: 112 },
          { name: 'Hoses', sell: 1000, grossProfit: 214 },
        ],
        belowFloorThisQuarter: 4,
        floorPct: 12,
        periodMarginPct: 14.4,
      },
    })
    expect(f.find((x) => x.id === 'category.lowest_margin')!.text).toBe(
      'Bearings has the lowest quoted margin: 11.2%, under the 12.0% floor'
    )
    expect(f.find((x) => x.id === 'margin.below_floor_quarter')!.text).toBe(
      '4 quotations were approved below the floor this quarter'
    )
  })
})
