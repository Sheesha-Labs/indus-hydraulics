import { describe, expect, it } from 'vitest'
import { ageBuckets, cashForecast, cashInDays } from './overview'

describe('ageBuckets', () => {
  it('sums per client and bucket, largest first; an unknown rate adds nothing', () => {
    const r = ageBuckets([
      { clientId: 'a', clientName: 'Sample Client LLC', bucket: 'current', outstandingAed: '1000' },
      { clientId: 'a', clientName: 'Sample Client LLC', bucket: '31_60', outstandingAed: '250.5' },
      { clientId: 'b', clientName: 'Example Buyer', bucket: '90_plus', outstandingAed: '5000' },
      { clientId: 'b', clientName: 'Example Buyer', bucket: '1_30', outstandingAed: null },
    ])
    expect(r.map((x) => [x.clientId, x.total])).toEqual([
      ['b', '5000.00'],
      ['a', '1250.50'],
    ])
    expect(r[1]!.buckets).toEqual({
      current: '1000.00',
      '1_30': '0.00',
      '31_60': '250.50',
      '61_90': '0.00',
      '90_plus': '0.00',
    })
  })
})

describe('cashForecast', () => {
  it('in by due date plus the client’s delay, out by expected date; overdue lands this week; beyond the horizon drops', () => {
    const f = cashForecast({
      today: '2026-12-04',
      weeks: 4,
      inflows: [
        { amountAed: '1000', due: '2026-12-05', delayDays: 0 },
        { amountAed: '2000', due: '2026-12-05', delayDays: 10 },
        { amountAed: '300', due: '2026-11-01', delayDays: 0 },
        { amountAed: '9', due: '2027-03-01', delayDays: 0 },
        { amountAed: '9', due: null, delayDays: 0 },
      ],
      outflows: [
        { amountAed: '700', on: '2026-12-20' },
        { amountAed: '1', on: null },
      ],
    })
    expect(f).toEqual([
      { week: 1, from: '2026-12-04', in: '1300.00', out: '0.00' },
      { week: 2, from: '2026-12-11', in: '2000.00', out: '0.00' },
      { week: 3, from: '2026-12-18', in: '0.00', out: '700.00' },
      { week: 4, from: '2026-12-25', in: '0.00', out: '0.00' },
    ])
    expect(cashInDays(f)).toBe('1300.00')
  })
})
