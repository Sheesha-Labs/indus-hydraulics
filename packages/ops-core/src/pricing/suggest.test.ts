import { describe, expect, it } from 'vitest'
import { suggestMargin, valueBand, type MarginHistoryRow } from './suggest'

const row = (
  pct: string,
  won: boolean,
  clientId: string | null,
  valueAed = '15000'
): MarginHistoryRow => ({
  marginPct: pct,
  won,
  clientId,
  tradeId: 'valves',
  valueAed,
  date: '2026-05-01',
})
const base = {
  clientId: 'c1',
  tradeId: 'valves',
  lineValueAed: '12000',
  globalDefaultPct: 18,
  floorPct: 12,
  hardMinPct: 5,
}

describe('suggestMargin (board 154, C12)', () => {
  it('uses the client × category × band history, won quotes weighing double', () => {
    const s = suggestMargin({
      ...base,
      history: [
        row('16', true, 'c1'),
        row('16', true, 'c1'),
        row('13', false, 'c1'),
        row('30', true, 'c2'),
      ],
    })
    expect(s.basis).toBe('client_category_band')
    // (16·2 + 16·2 + 13) / 5 = 15.4
    expect(s.pct).toBe('15.4')
    expect(s.evidence).toEqual({ quotes: 3, won: 2, avgPct: '15.4', band: [13, 16] })
    expect(s.valueBand).toEqual([10000, 25000])
    expect(s.flags).toEqual([])
  })

  it('falls back to the category band, then the category default, then the global default', () => {
    const others = [row('20', true, 'c2'), row('20', false, 'c3'), row('20', false, 'c4')]
    expect(suggestMargin({ ...base, history: others }).basis).toBe('category_band')
    expect(suggestMargin({ ...base, history: [], categoryDefaultPct: 22 })).toMatchObject({
      basis: 'category_default',
      pct: '22.0',
    })
    expect(suggestMargin({ ...base, history: [] })).toMatchObject({
      basis: 'global_default',
      pct: '18.0',
    })
  })

  it('another band does not count', () => {
    const s = suggestMargin({
      ...base,
      history: [
        row('30', true, 'c1', '500'),
        row('30', true, 'c1', '500'),
        row('30', true, 'c1', '500'),
      ],
    })
    expect(s.basis).toBe('global_default')
  })

  it('never below the hard minimum (5%); below the floor is flagged', () => {
    const low = [row('3', true, 'c1'), row('3', true, 'c1'), row('4', true, 'c1')]
    const s = suggestMargin({ ...base, history: low })
    expect(s.pct).toBe('5.0')
    expect(s.flags).toEqual(['clamped_to_hard_min', 'below_floor'])
    const nine = suggestMargin({ ...base, history: [], globalDefaultPct: 9.8 })
    expect(nine.flags).toEqual(['below_floor'])
  })

  it('flags a last price to this client below what this margin would quote', () => {
    const s = suggestMargin({
      ...base,
      history: [],
      lastPriceToClient: {
        unitPrice: '3200.00',
        currency: 'USD',
        date: '2026-03-01',
        outcome: 'won',
      },
      landedUnitInLastCurrency: '2915.00',
    })
    expect(s.flags).toContain('last_price_lower')
  })

  it('value bands', () => {
    expect(valueBand('100')).toEqual([0, 2500])
    expect(valueBand('2500')).toEqual([2500, 10000])
    expect(valueBand('250000')).toEqual([100000, null])
  })
})
