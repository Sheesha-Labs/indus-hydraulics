import { describe, expect, it } from 'vitest'
import { creditHoldDue, invoiceAllocationState, planPaymentReminders } from './allocation'

describe('invoiceAllocationState', () => {
  it('the board fixture: 288.60 short at 99.87% → short_paid', () => {
    expect(
      invoiceAllocationState({
        total: '229698',
        advanceAllocated: '68909.40',
        allocations: ['160500'],
        shortPaidPct: 95,
      })
    ).toEqual({
      remaining: '288.60',
      paidPct: '99.87',
      status: 'short_paid',
      shortBy: '288.60',
    })
  })
  it('nothing received beyond the advance is sent; under the threshold part paid; in full paid', () => {
    expect(
      invoiceAllocationState({
        total: '1000',
        advanceAllocated: '300',
        allocations: [],
        shortPaidPct: 95,
      }).status
    ).toBe('sent')
    expect(
      invoiceAllocationState({
        total: '1000',
        advanceAllocated: '0',
        allocations: ['500'],
        shortPaidPct: 95,
      }).status
    ).toBe('part_paid')
    expect(
      invoiceAllocationState({
        total: '1000',
        advanceAllocated: '0',
        allocations: ['600', '450'],
        shortPaidPct: 95,
      })
    ).toMatchObject({ status: 'paid', remaining: '0.00' })
    expect(
      invoiceAllocationState({
        total: '0',
        advanceAllocated: '0',
        allocations: [],
        shortPaidPct: 95,
      }).status
    ).toBe('paid')
  })
})

describe('planPaymentReminders', () => {
  it('−7, due, +7, +14 on working days, then the call task; a step turned off is skipped', () => {
    expect(
      planPaymentReminders({
        dueAt: '2027-03-11',
        steps: [-7, 0, 7, 14],
        callTaskAfterDays: 21,
        plan: { minus7: true, plus14: false },
      })
    ).toEqual([
      { step: 'minus7', dueOn: '2027-03-04' },
      { step: 'due', dueOn: '2027-03-11' },
      { step: 'plus7', dueOn: '2027-03-18' },
      { step: 'call', dueOn: '2027-04-01' },
    ])
    expect(
      planPaymentReminders({
        dueAt: '2027-03-13',
        steps: [0, 3],
        callTaskAfterDays: 21,
        plan: {},
        holidays: new Set(['2027-03-15']),
      }).slice(0, 2)
    ).toEqual([
      { step: 'due', dueOn: '2027-03-16' },
      { step: 'plus3', dueOn: '2027-03-16' },
    ])
  })
})

describe('creditHoldDue', () => {
  it('holds when any invoice is 30 days overdue, naming the oldest', () => {
    const r = creditHoldDue({
      today: '2027-04-15',
      days: 30,
      invoices: [
        { number: 'INDUS/INV1', dueAt: '2027-03-01', status: 'overdue' },
        { number: 'INDUS/INV2', dueAt: '2027-03-20', status: 'part_paid' },
        { number: 'INDUS/INV3', dueAt: '2027-01-01', status: 'paid' },
      ],
    })
    expect(r).toEqual({ hold: true, reason: 'INDUS/INV1 45 days overdue' })
    expect(
      creditHoldDue({
        today: '2027-03-25',
        days: 30,
        invoices: [{ number: null, dueAt: '2027-03-01', status: 'sent' }],
      })
    ).toEqual({ hold: false, reason: null })
  })
})
