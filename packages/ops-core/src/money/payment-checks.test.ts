import { describe, expect, it } from 'vitest'
import {
  maskIban,
  paymentReadiness,
  runPaymentChecks,
  type PaymentCheckInput,
} from './payment-checks'

const base: PaymentCheckInput = {
  kind: 'balance',
  amount: '7000',
  poTotal: '10000',
  approvedOnPo: '3000',
  matchingGateOpen: true,
  supplierInvoice: 'matched',
  advancePaid: true,
  trigger: { kind: 'after_inspection', met: true, detail: 'Inspection released 2026-12-01' },
  inspection: { required: true, released: true },
  bank: { status: 'verified', superseded: false, coolingOffUntil: null, changePending: false },
  screening: { clear: true, checkedOn: '2026-11-20T00:00:00Z' },
  valueUsd: '7000',
  rescreenDays: 90,
  now: '2026-12-03T00:00:00Z',
}
const status = (i: PaymentCheckInput) =>
  Object.fromEntries(runPaymentChecks(i).map((c) => [c.key, c.status]))

describe('runPaymentChecks', () => {
  it('a supplier invoice mismatch holds every payment on the PO (S28 board 200)', () => {
    for (const kind of ['balance', 'advance'] as const) {
      const c = runPaymentChecks({ ...base, kind, invoiceMismatch: '+EUR 1,100' })
      expect(c.find((x) => x.key === 'proforma_or_invoice_match')).toEqual({
        key: 'proforma_or_invoice_match',
        status: 'fail',
        detail: 'Supplier invoice mismatch · +EUR 1,100 not on the PO',
      })
      expect(paymentReadiness(c)).toBe('blocked')
    }
    expect(paymentReadiness(runPaymentChecks({ ...base, invoiceMismatch: null }))).toBe('ready')
  })
  it('every check passes: ready for the Owner', () => {
    expect(paymentReadiness(runPaymentChecks(base))).toBe('ready')
  })
  it('a bank change requested blocks with the cooling-off copy', () => {
    const c = runPaymentChecks({ ...base, bank: { ...base.bank!, changePending: true } })
    expect(paymentReadiness(c)).toBe('blocked')
    expect(c.find((x) => x.key === 'bank_verified')!.detail).toMatch(/waits 24 hours/)
    expect(
      status({ ...base, bank: { ...base.bank!, coolingOffUntil: '2026-12-04T00:00:00Z' } })
        .bank_verified
    ).toBe('fail')
    expect(status({ ...base, bank: { ...base.bank!, superseded: true } }).bank_verified).toBe(
      'fail'
    )
    expect(
      status({ ...base, bank: { ...base.bank!, status: 'pending_verification' } }).bank_verified
    ).toBe('fail')
    expect(status({ ...base, bank: null }).bank_verified).toBe('fail')
  })
  it('over the PO, an invoice mismatch, an unpaid advance fail; missing invoice and trigger are pending', () => {
    expect(status({ ...base, amount: '7000.01' }).po_match).toBe('fail')
    expect(status({ ...base, supplierInvoice: 'mismatch' }).proforma_or_invoice_match).toBe('fail')
    expect(status({ ...base, supplierInvoice: 'missing' }).proforma_or_invoice_match).toBe(
      'pending'
    )
    expect(status({ ...base, advancePaid: false }).advance_paid).toBe('fail')
    expect(status({ ...base, advancePaid: null }).advance_paid).toBe('pass')
    expect(
      paymentReadiness(runPaymentChecks({ ...base, trigger: { ...base.trigger, met: false } }))
    ).toBe('pending')
  })
  it('an advance: proforma gate, no advance check, inspection not needed yet', () => {
    const s = status({
      ...base,
      kind: 'advance',
      matchingGateOpen: false,
      inspection: { required: true, released: false },
    })
    expect(s).toMatchObject({
      proforma_or_invoice_match: 'pending',
      advance_paid: 'not_applicable',
      inspection_released: 'not_applicable',
    })
    expect(status({ ...base, kind: 'advance' }).proforma_or_invoice_match).toBe('pass')
    expect(
      status({ ...base, inspection: { required: false, released: false } }).inspection_released
    ).toBe('not_applicable')
    expect(
      status({ ...base, inspection: { required: true, released: false } }).inspection_released
    ).toBe('pending')
  })
  it('screening: missing, a match, stale, and the 90-day limit above USD 50,000', () => {
    expect(status({ ...base, screening: null }).screening_clear).toBe('pending')
    expect(
      status({ ...base, screening: { clear: false, checkedOn: base.now } }).screening_clear
    ).toBe('fail')
    expect(
      status({ ...base, screening: { clear: true, checkedOn: '2026-08-01T00:00:00Z' } })
        .screening_clear
    ).toBe('pending')
    expect(
      status({
        ...base,
        rescreenDays: 365,
        valueUsd: '60000',
        screening: { clear: true, checkedOn: '2026-08-01T00:00:00Z' },
      }).screening_clear
    ).toBe('pending')
    expect(
      status({
        ...base,
        rescreenDays: 365,
        valueUsd: '6000',
        screening: { clear: true, checkedOn: '2026-08-01T00:00:00Z' },
      }).screening_clear
    ).toBe('pass')
  })
  it('masks the IBAN for anyone but the Owner', () => {
    expect(maskIban('AE000000000000000000000', false)).toBe('•••• 0000')
    expect(maskIban('AE00 0000 0000 0000 0000 000', true)).toBe('AE00 0000 0000 0000 0000 000')
    expect(maskIban(null, true)).toBe('—')
  })
})
