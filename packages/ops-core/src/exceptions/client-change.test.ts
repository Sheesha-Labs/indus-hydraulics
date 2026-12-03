import { describe, expect, it } from 'vitest'
import { cancellationCharge, changeImpact, clausePercent, revisedOrderTotal } from './client-change'

const base = {
  cancelledValue: '50640',
  currency: 'USD',
  clausePct: 25,
  costToIndusAed: '990',
  fxAedPerUnit: '3.6725',
} as const

describe('cancellationCharge (board 198)', () => {
  it('per terms: 25% of USD 50,640 is USD 12,660', () => {
    expect(cancellationCharge({ ...base, policy: 'per_terms' })).toMatchObject({
      chargeAmount: '12660.0000',
      chargeCurrency: 'USD',
      perTermsAmount: '12660.0000',
      perTermsBlocked: null,
    })
  })
  it('cost only: AED 990 at the locked rate is USD 269.57 (270 on screen)', () => {
    const c = cancellationCharge({ ...base, policy: 'cost_only' })
    expect(c.chargeAmount).toBe('269.5711')
    expect(Math.round(Number(c.costInOrderCurrency))).toBe(270)
  })
  it('waive charges nothing', () => {
    expect(cancellationCharge({ ...base, policy: 'waive' }).chargeAmount).toBe('0.0000')
  })
  it('per terms is blocked without a clause', () => {
    const c = cancellationCharge({ ...base, clausePct: null, policy: 'cost_only' })
    expect(c.perTermsBlocked).toBe('No cancellation clause in this client’s terms')
    expect(() => cancellationCharge({ ...base, clausePct: null, policy: 'per_terms' })).toThrow(
      /No cancellation clause/
    )
  })
})

describe('clausePercent', () => {
  it('prefers a _pct variable, preset value first, then the text', () => {
    expect(clausePercent('x', { cancel_pct: 20 }, { cancel_pct: 25 })).toBe(25)
    expect(clausePercent('x', { cancel_pct: 20 })).toBe(20)
    expect(
      clausePercent('Cancellation after order confirmation: 25% of the cancelled value.', {})
    ).toBe(25)
    expect(clausePercent('No charge.', {})).toBeNull()
  })
})

describe('changeImpact', () => {
  const line = { supplierAmount: '1000', supplierCurrency: 'EUR', fxAedPerUnit: '4' }
  it('reads each line: not ordered, restocking, in production, unknown, shipped', () => {
    const r = changeImpact([
      { ...line, key: 'a', poStatus: 'approved', answer: null },
      { ...line, key: 'b', poStatus: 'acknowledged', answer: { canCancel: true, feePct: 15 } },
      { ...line, key: 'c', poStatus: 'in_production', answer: null },
      { ...line, key: 'd', poStatus: 'acknowledged', answer: null },
      { ...line, key: 'e', poStatus: 'shipped', answer: null },
    ])
    expect(r.lines.map((l) => [l.canChange, l.label, l.costToIndusAed])).toEqual([
      ['yes', 'Yes · not yet ordered', '0.0000'],
      ['yes_with_fee', 'Yes · 15% restocking', '600.0000'],
      ['no_in_production', 'No · in production', '4000.0000'],
      ['unknown', 'Not known · ask the supplier', null],
      ['shipped', 'Shipped · use a return and claim', '4000.0000'],
    ])
    expect(r.costToIndusAed).toBeNull()
    expect(
      changeImpact(
        r.lines
          .slice(0, 2)
          .map((_, k) => ({ ...line, key: String(k), poStatus: 'approved', answer: null }))
      ).costToIndusAed
    ).toBe('0.0000')
  })
  it('a supplier who says no costs the full line', () => {
    const r = changeImpact([
      { ...line, key: 'x', poStatus: 'acknowledged', answer: { canCancel: false, feePct: null } },
    ])
    expect(r.lines[0]).toMatchObject({ canChange: 'no_in_production', costToIndusAed: '4000.0000' })
  })
  it('revised order total', () => {
    expect(revisedOrderTotal('100000', '50640')).toBe('49360.0000')
  })
})
