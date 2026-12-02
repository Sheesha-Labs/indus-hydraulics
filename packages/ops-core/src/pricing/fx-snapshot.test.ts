import { describe, expect, it } from 'vitest'
import { repriceEffect, snapshotRates } from './fx-snapshot'

describe('FX snapshot and reprice effect (board 161)', () => {
  const snap = snapshotRates(
    [
      { currency: 'EUR', aedPerUnit: '4.0000' },
      { currency: 'USD', aedPerUnit: '3.6725' },
    ],
    '2026-09-20'
  )

  it('snapshot keeps AED at 1 and the rate date', () => {
    expect(snap).toEqual({
      rates: { AED: '1.0000', EUR: '4.0000', USD: '3.6725' },
      rateDate: '2026-09-20',
      source: 'CBUAE',
    })
  })

  it('EUR +2.6%: exceeds 2%, landed moves with the goods value, margin falls at today’s prices', () => {
    const e = repriceEffect(
      snap,
      { EUR: '4.1040', USD: '3.6725' },
      [
        { currency: 'EUR', baseAed: '100000', landedAed: '110000', sellAed: '130000' },
        { currency: 'USD', baseAed: '50000', landedAed: '55000', sellAed: '65000' },
      ],
      2
    )
    expect(e.moves).toEqual([
      { currency: 'EUR', from: '4.0000', to: '4.1040', pct: '2.6000' },
      { currency: 'USD', from: '3.6725', to: '3.6725', pct: '0.0000' },
    ])
    expect(e.landedDeltaAed).toBe('2600.00')
    expect(e.exceeds).toBe(true)
    expect(Number(e.marginAfterPct)).toBeLessThan(Number(e.marginBeforePct))
  })

  it('1.5% does not exceed 2%', () => {
    const e = repriceEffect(
      snap,
      { EUR: '4.0600' },
      [{ currency: 'EUR', baseAed: '1000', landedAed: '1100', sellAed: '1300' }],
      2
    )
    expect(e.exceeds).toBe(false)
  })
})
