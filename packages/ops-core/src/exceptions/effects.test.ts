import { describe, expect, it } from 'vitest'
import { DEFAULT_COUNTRY_WEEKENDS } from '../calendar/weekends'
import {
  balanceAfterDeductions,
  dateEffect,
  marginPct,
  reinspectionCostAllocation,
} from './effects'

const calendar = (holidays: Array<{ date: string }> = []) => ({
  country: 'AE',
  holidays: holidays.map((h) => ({ country: 'AE', date: h.date, kind: 'public_holiday' as const })),
  weekends: DEFAULT_COUNTRY_WEEKENDS,
})

describe('dateEffect (board 196)', () => {
  it('the board fixture: rework ready Friday 14 Nov, re-inspection Monday 17 Nov, client 1 Dec → 5 Dec', () => {
    expect(
      dateEffect({
        reworkReadyBy: '2025-11-14',
        reinspectionLeadDays: 1,
        freightLeadDays: 14,
        originalClientDate: '2025-12-01',
        calendar: calendar(),
      })
    ).toEqual({ newReadyDate: '2025-11-17', newClientDate: '2025-12-05', slipWorkingDays: 4 })
  })

  it('skips a UAE holiday on the way and in the count', () => {
    const r = dateEffect({
      reworkReadyBy: '2025-11-14',
      reinspectionLeadDays: 1,
      freightLeadDays: 14,
      originalClientDate: '2025-12-01',
      calendar: calendar([{ date: '2025-12-02' }, { date: '2025-12-03' }]),
    })
    expect(r).toEqual({
      newReadyDate: '2025-11-17',
      newClientDate: '2025-12-09',
      slipWorkingDays: 4,
    })
  })

  it('a rework ready on a weekend starts from the next working day', () => {
    const r = dateEffect({
      reworkReadyBy: '2025-11-15',
      reinspectionLeadDays: 1,
      freightLeadDays: 0,
      originalClientDate: '2025-12-31',
      calendar: calendar(),
    })
    expect(r.newReadyDate).toBe('2025-11-18')
  })

  it('leaves the client date alone when there is room', () => {
    expect(
      dateEffect({
        reworkReadyBy: '2025-11-14',
        reinspectionLeadDays: 1,
        freightLeadDays: 5,
        originalClientDate: '2025-12-01',
        calendar: calendar(),
      })
    ).toEqual({ newReadyDate: '2025-11-17', newClientDate: '2025-12-01', slipWorkingDays: 0 })
  })
})

describe('reinspectionCostAllocation', () => {
  it('charges the supplier for their defect when the policy says so', () => {
    expect(reinspectionCostAllocation({ defectParty: 'supplier', policy: 'charge_supplier' })).toBe(
      'charge_supplier'
    )
  })
  it('otherwise Indus absorbs it', () => {
    expect(reinspectionCostAllocation({ defectParty: 'supplier', policy: 'indus_absorbs' })).toBe(
      'indus_absorbs'
    )
    for (const p of ['indus', 'client', 'unknown'] as const)
      expect(reinspectionCostAllocation({ defectParty: p, policy: 'charge_supplier' })).toBe(
        'indus_absorbs'
      )
  })
})

describe('marginPct', () => {
  it('is the margin on sell to one place, null without a sell', () => {
    expect(marginPct('1000', '800')).toBe('20.0')
    expect(marginPct('0', '800')).toBeNull()
  })
})

describe('balanceAfterDeductions', () => {
  it('takes the advances and agreed deductions off the total, never below zero', () => {
    expect(
      balanceAfterDeductions({ total: '10000', advances: ['3000'], deductions: ['640'] })
    ).toBe('6360.0000')
    expect(balanceAfterDeductions({ total: '100', advances: ['100'], deductions: ['5'] })).toBe(
      '0.0000'
    )
  })
})
