import { describe, expect, it } from 'vitest'
import { DEFAULT_COUNTRY_WEEKENDS } from '../calendar/weekends'
import { resourceEffectLine, resourceOptions, type ResourceOptionsInput } from './resource'

const base: ResourceOptionsInput = {
  trigger: 'cancelled',
  qty: 14,
  sellTotal: '61600',
  currentLandedTotal: '49280',
  today: '2025-11-12',
  clientDate: '2025-12-08',
  freightLeadDays: 5,
  sameSupplier: { leadWeeks: 14, landedTotal: '49280' },
  newPrice: null,
  alternatives: [
    {
      key: 'q-b',
      label: 'Second-best from Compare',
      landedTotal: '53592',
      leadWeeks: 3,
      qtyAvailable: 8,
      quoteValidUntil: '2025-12-31',
      approved: true,
    },
    {
      key: 'q-c',
      label: 'Third',
      landedTotal: '58000',
      leadWeeks: 2,
      qtyAvailable: null,
      quoteValidUntil: null,
      approved: true,
    },
  ],
  advancePaid: true,
  floorPct: 12,
  hardMinPct: 5,
  calendar: { country: 'AE', holidays: [], weekends: DEFAULT_COUNTRY_WEEKENDS },
}

describe('resourceOptions (board 197)', () => {
  it('the board options: wait 20 → 20, re-source 20 → 13 suggested, partial → 16 with a split delivery', () => {
    const o = resourceOptions(base)
    expect(o.map((x) => [x.key, x.marginBeforePct, x.marginAfterPct, x.suggested])).toEqual([
      ['wait', '20.0', '20.0', false],
      ['resource', '20.0', '13.0', true],
      ['partial', '20.0', '16.0', false],
    ])
    const [wait, resource, partial] = o
    expect(resource!.alternativeKey).toBe('q-b')
    expect(resource!.slipWeeks).toBe(1)
    expect(resource!.advanceAtRisk).toBe(true)
    expect(wait!.slipWeeks).toBeGreaterThan(9)
    expect(partial!.flags).toContain('split_delivery')
    expect(resourceEffectLine(resource!)).toBe('Margin 20% → 13% · client date +1 wk')
    expect(resourceEffectLine(partial!)).toBe('Margin 20% → 16% · split delivery')
  })

  it('flags a lapsed quote and a supplier not through the gate', () => {
    const o = resourceOptions({
      ...base,
      alternatives: [{ ...base.alternatives[0]!, quoteValidUntil: '2025-11-01', approved: false }],
    })
    expect(o.find((x) => x.key === 'resource')!.flags).toEqual([
      'quote_lapsed',
      'supplier_not_approved',
    ])
  })

  it('marks below the floor and never suggests below the hard minimum', () => {
    const o = resourceOptions({
      ...base,
      sameSupplier: null,
      alternatives: [{ ...base.alternatives[0]!, landedTotal: '59000', qtyAvailable: null }],
    })
    expect(o).toHaveLength(1)
    expect(o[0]!.marginAfterPct).toBe('4.2')
    expect(o[0]!.flags).toEqual(['below_minimum', 'below_floor'])
    expect(o[0]!.suggested).toBe(false)
    const floor = resourceOptions({
      ...base,
      sameSupplier: null,
      alternatives: [{ ...base.alternatives[0]!, landedTotal: '55000', qtyAvailable: null }],
    })
    expect(floor[0]!.flags).toEqual(['below_floor'])
    expect(floor[0]!.suggested).toBe(true)
  })

  it('offers the new price only on a price change, on time', () => {
    expect(resourceOptions(base).some((x) => x.key === 'accept_new_price')).toBe(false)
    const o = resourceOptions({
      ...base,
      trigger: 'price_change',
      newPrice: { landedTotal: '52000' },
    })
    const p = o.find((x) => x.key === 'accept_new_price')!
    expect(p).toMatchObject({
      marginAfterPct: '15.6',
      slipWorkingDays: 0,
      clientDateAfter: '2025-12-08',
    })
    expect(p.suggested).toBe(true)
  })

  it('an alternative in time does not move the client date', () => {
    const o = resourceOptions({ ...base, clientDate: '2026-01-30' })
    expect(o.find((x) => x.key === 'resource')).toMatchObject({
      slipWorkingDays: 0,
      slipWeeks: 0,
      clientDateAfter: '2026-01-30',
    })
  })
  it('margins are unknown without a stored landed cost', () => {
    const o = resourceOptions({
      ...base,
      currentLandedTotal: null,
      sameSupplier: { leadWeeks: 14, landedTotal: null },
      trigger: 'price_change',
      newPrice: { landedTotal: null },
    })
    const p = o.find((x) => x.key === 'accept_new_price')!
    expect(p.marginAfterPct).toBeNull()
    expect(p.flags).toEqual([])
    expect(resourceEffectLine(p)).toBe('Margin unknown · client date on time')
  })
})
