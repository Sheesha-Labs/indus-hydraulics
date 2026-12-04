import { describe, expect, it } from 'vitest'
import { balanceTrigger, paymentPlan, triggerMetOn, type TriggerFacts } from './payment-plan'

describe('balanceTrigger', () => {
  it.each([
    ['30% advance, balance against copy of B/L', 'on_bill_of_lading', null],
    ['Balance against AWB copy', 'on_bill_of_lading', null],
    ['Balance after TPI inspection', 'after_inspection', null],
    ['70% upon inspection release', 'after_inspection', null],
    ['Balance on delivery', 'on_delivery', null],
    ['Net 30 days from invoice', 'days_after_invoice', 30],
    ['45 days after date of invoice', 'days_after_invoice', 45],
    ['Balance before shipment', 'before_dispatch', null],
    [null, 'before_dispatch', null],
  ])('%s', (terms, trigger, day) => {
    expect(balanceTrigger(terms)).toEqual({ trigger, triggerDay: day })
  })
})

describe('paymentPlan', () => {
  it('splits an advance and a balance to 2 dp', () => {
    expect(
      paymentPlan({ total: '41260.0000', advancePct: '30', paymentTerms: 'balance against B/L' })
    ).toEqual([
      { kind: 'advance', pct: '30', amount: '12378.00', trigger: 'with_po', triggerDay: null },
      {
        kind: 'balance',
        pct: '70.0000',
        amount: '28882.00',
        trigger: 'on_bill_of_lading',
        triggerDay: null,
      },
    ])
  })
  it('has only a balance without an advance', () => {
    const p = paymentPlan({
      total: '1000',
      advancePct: null,
      paymentTerms: 'net 60 days from invoice',
    })
    expect(p).toHaveLength(1)
    expect(p[0]).toMatchObject({
      kind: 'balance',
      amount: '1000.00',
      trigger: 'days_after_invoice',
      triggerDay: 60,
    })
  })
  it('has only an advance at 100% (and caps above it)', () => {
    expect(paymentPlan({ total: '500', advancePct: '120', paymentTerms: null })).toEqual([
      { kind: 'advance', pct: '100', amount: '500.00', trigger: 'with_po', triggerDay: null },
    ])
  })
  it('treats a zero or negative advance as none', () => {
    expect(paymentPlan({ total: '10', advancePct: '0', paymentTerms: null })[0]?.kind).toBe(
      'balance'
    )
    expect(paymentPlan({ total: '10', advancePct: '-5', paymentTerms: null })[0]?.kind).toBe(
      'balance'
    )
  })
})

describe('triggerMetOn', () => {
  const f: TriggerFacts = {
    gateOpenOn: '2026-12-01',
    readyOn: '2026-12-10',
    inspectionReleasedOn: null,
    billOfLadingOn: '2026-12-20',
    deliveredOn: null,
    supplierInvoiceOn: '2026-11-20',
    today: '2026-12-15',
  }
  it('maps each trigger to its fact', () => {
    expect(triggerMetOn({ trigger: 'with_po', triggerDay: null }, f)).toBe('2026-12-01')
    expect(triggerMetOn({ trigger: 'before_dispatch', triggerDay: null }, f)).toBe('2026-12-10')
    expect(triggerMetOn({ trigger: 'after_inspection', triggerDay: null }, f)).toBeNull()
    expect(triggerMetOn({ trigger: 'on_delivery', triggerDay: null }, f)).toBeNull()
    expect(triggerMetOn({ trigger: 'other', triggerDay: null }, f)).toBeNull()
  })
  it('never returns a date after today', () => {
    expect(triggerMetOn({ trigger: 'on_bill_of_lading', triggerDay: null }, f)).toBeNull()
  })
  it('counts days after the supplier invoice', () => {
    expect(triggerMetOn({ trigger: 'days_after_invoice', triggerDay: 25 }, f)).toBe('2026-12-15')
    expect(triggerMetOn({ trigger: 'days_after_invoice', triggerDay: 26 }, f)).toBeNull()
    expect(
      triggerMetOn(
        { trigger: 'days_after_invoice', triggerDay: 5 },
        { ...f, supplierInvoiceOn: null }
      )
    ).toBeNull()
  })
})
