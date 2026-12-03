import { describe, expect, it } from 'vitest'
import { cargoFacts, cargoText } from './cargo'

const a = {
  label: 'A',
  origin: { city: 'Example Town', country: 'Italy' },
  readyDate: '2026-12-20',
  cases: 3,
  grossKg: 412.5,
  volumeM3: 1.2,
  hsCodes: ['8481.80'],
  valueUsd: 7000,
  source: 'packing_list' as const,
  dangerousGoods: false,
}

describe('cargoFacts', () => {
  it('sums complete pickups', () => {
    const c = cargoFacts([
      a,
      { ...a, label: 'B', cases: 2, grossKg: 100.25, volumeM3: 0.4, valueUsd: 1500 },
    ])
    expect(c.totals).toEqual({ cases: 5, grossKg: 512.75, volumeM3: 1.6, valueUsd: 8500 })
    expect(c.missing).toEqual([])
    expect(c.dangerousGoods).toBe(false)
  })

  it('names every missing figure and leaves a total unknown when one pickup lacks it', () => {
    const c = cargoFacts([
      a,
      {
        ...a,
        label: 'B',
        readyDate: null,
        cases: null,
        grossKg: null,
        volumeM3: null,
        origin: { city: null, country: null },
        source: null,
        dangerousGoods: null,
      },
    ])
    expect(c.totals).toEqual({ cases: null, grossKg: null, volumeM3: null, valueUsd: 14000 })
    expect(c.missing).toEqual([
      'B: ready date not yet confirmed by supplier',
      'B: cases not yet confirmed by supplier',
      'B: weight not yet confirmed by supplier',
      'B: volume not yet confirmed by supplier',
      'B: pickup address not known',
    ])
    expect(c.dangerousGoods).toBeNull()
    expect(cargoText(c)).toContain(
      'Pickup B: address to be confirmed\nReady: to be confirmed\ncases to be confirmed'
    )
    expect(cargoText(c)).toContain('Dangerous goods: not declared')
  })

  it('an empty order has no totals; a stated DG flag wins', () => {
    expect(cargoFacts([]).totals).toEqual({
      cases: null,
      grossKg: null,
      volumeM3: null,
      valueUsd: null,
    })
    const c = cargoFacts([{ ...a, dangerousGoods: true }])
    expect(c.dangerousGoods).toBe(true)
    expect(cargoText(c)).toBe(
      'Pickup A: Example Town, Italy\nReady: 2026-12-20\n3 cases · 412.5 kg gross · 1.2 m³\nHS 8481.80\n\nTotal: 3 cases · 412.5 kg gross · 1.2 m³\n\nDangerous goods: yes'
    )
  })
})
