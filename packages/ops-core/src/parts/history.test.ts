import { describe, expect, it } from 'vitest'
import { bestSuppliers, toChartSeries, typicalMargin, type PriceObservation } from './history'

const q = (o: Partial<PriceObservation>): PriceObservation => ({
  source: 'supplier_quote',
  on: '2026-11-14',
  label: 'Example',
  companyId: 'a',
  unitPrice: '100',
  currency: 'EUR',
  fxAedPerUnit: '4.0000000000',
  leadText: null,
  marginPct: null,
  outcome: null,
  ...o,
})

describe('toChartSeries (board 163)', () => {
  it('converts each point at its own FX and drops points without one', () => {
    const r = toChartSeries(
      [
        q({}),
        q({ on: '2026-10-01', fxAedPerUnit: '3.9000000000' }),
        q({ fxAedPerUnit: null }),
        q({
          source: 'quotation',
          currency: 'AED',
          unitPrice: '490',
          fxAedPerUnit: null,
          outcome: 'won',
        }),
      ],
      'AED',
      '3.6725'
    )
    expect(r.dropped).toBe(1)
    const s = r.series.find((x) => x.kind === 'supplier')!
    expect(s.points).toEqual([
      { on: '2026-10-01', value: 390 },
      { on: '2026-11-14', value: 400 },
    ])
    expect(r.series.find((x) => x.kind === 'won')!.points[0]!.value).toBe(490)
  })
  it('shows USD through the peg', () => {
    const r = toChartSeries(
      [q({ currency: 'AED', unitPrice: '367.25', fxAedPerUnit: null })],
      'USD',
      '3.6725'
    )
    expect(r.series[0]!.points[0]!.value).toBe(100)
  })
})

describe('typicalMargin and bestSuppliers', () => {
  it('takes the median margin and counts wins', () => {
    expect(
      typicalMargin([
        q({ source: 'quotation', marginPct: '14', outcome: 'won' }),
        q({ source: 'quotation', marginPct: '16', outcome: 'lost' }),
        q({ source: 'quotation', marginPct: '20', outcome: 'won' }),
      ])
    ).toEqual({ medianPct: 16, count: 3, won: 2 })
  })
  it('ranks by the latest price in AED, then ex-stock, then reply rate', () => {
    const best = bestSuppliers(
      [
        q({ companyId: 'a', label: 'A', unitPrice: '100' }),
        q({ companyId: 'a', label: 'A', unitPrice: '80', on: '2025-01-01' }),
        q({ companyId: 'b', label: 'B', unitPrice: '100', leadText: 'Ex stock' }),
        q({ companyId: 'c', label: 'C', unitPrice: '90' }),
      ],
      { a: 98, b: 50 }
    )
    expect(best.map((b) => [b.label, b.reasons])).toEqual([
      ['C', ['Cheapest landed']],
      ['B', ['Ex-stock', '50% reply']],
      ['A', ['98% reply']],
    ])
  })
})
