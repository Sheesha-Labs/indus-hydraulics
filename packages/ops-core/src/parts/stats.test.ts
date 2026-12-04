import { describe, expect, it } from 'vitest'
import { partNoNorm } from './normalise'
import { isAskedOften, priceTrendPct, winRateByValue } from './stats'

describe('part numbers (board 162)', () => {
  it('reads every spelling of one part as one', () => {
    for (const s of ['6316-C3', '6316C3', '6316 C3', '6316c3', ' 6316/C3 '])
      expect(partNoNorm(s)).toBe('6316C3')
    expect(partNoNorm('6316-2RS-C3')).toBe('63162RSC3')
  })
})

describe('winRateByValue', () => {
  it('weighs decided quotations by value', () => {
    expect(
      winRateByValue([
        { valueAed: 3000, outcome: 'won' },
        { valueAed: 1000, outcome: 'lost' },
        { valueAed: 9000, outcome: null },
      ])
    ).toBe(75)
    expect(winRateByValue([{ valueAed: 10, outcome: null }])).toBeNull()
  })
})

describe('priceTrendPct', () => {
  it('compares the last quarter’s median with the quarter before', () => {
    expect(
      priceTrendPct(
        [
          { on: '2026-11-20', unitPriceAed: 110 },
          { on: '2026-10-01', unitPriceAed: 112 },
          { on: '2026-08-01', unitPriceAed: 100 },
          { on: '2026-07-01', unitPriceAed: 100 },
          { on: '2025-01-01', unitPriceAed: 1 },
        ],
        '2026-12-04'
      )
    ).toBe(11)
    expect(priceTrendPct([{ on: '2026-11-20', unitPriceAed: 110 }], '2026-12-04')).toBeNull()
  })
})

describe('isAskedOften', () => {
  it('needs both the asks and the clients', () => {
    const s = { minAsks: 5, minClients: 3, windowMonths: 6 }
    expect(isAskedOften({ asked6m: 5, clients6m: 3 }, s)).toBe(true)
    expect(isAskedOften({ asked6m: 9, clients6m: 2 }, s)).toBe(false)
  })
})
