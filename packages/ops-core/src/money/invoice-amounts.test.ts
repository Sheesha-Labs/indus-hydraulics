import { describe, expect, it } from 'vitest'
import { dueDateFromTerms, invoiceAmounts } from './invoice-amounts'

describe('invoiceAmounts', () => {
  it('the board fixture: USD 229,698.00 less the advance 68,909.40 leaves 160,788.60', () => {
    expect(
      invoiceAmounts({ subtotal: '218760', vat: '10938', advanceAvailable: '68909.40' })
    ).toEqual({
      subtotal: '218760.00',
      vat: '10938.00',
      total: '229698.00',
      advanceDeducted: '68909.40',
      amountDue: '160788.60',
      advanceCarried: '0.00',
    })
  })
  it('an advance larger than a split invoice carries the rest; none or negative deducts nothing', () => {
    expect(invoiceAmounts({ subtotal: '1000', vat: '50', advanceAvailable: '3000' })).toMatchObject(
      { advanceDeducted: '1050.00', amountDue: '0.00', advanceCarried: '1950.00' }
    )
    expect(invoiceAmounts({ subtotal: '1000', vat: '0', advanceAvailable: '0' })).toMatchObject({
      advanceDeducted: '0.00',
      amountDue: '1000.00',
    })
    expect(invoiceAmounts({ subtotal: '1000', vat: '0', advanceAvailable: '-5' })).toMatchObject({
      advanceDeducted: '0.00',
      advanceCarried: '0.00',
    })
  })
})

describe('dueDateFromTerms', () => {
  it('reads days from invoice or delivery, and net N', () => {
    expect(
      dueDateFromTerms({
        invoiceDate: '2027-01-10',
        deliveredDate: '2027-01-05',
        paymentTerms: '30% advance, balance 60 days from invoice',
      })
    ).toEqual({ dueDate: '2027-03-11', days: 60, from: 'invoice' })
    expect(
      dueDateFromTerms({
        invoiceDate: '2027-01-10',
        deliveredDate: '2027-01-05',
        paymentTerms: 'Balance 30 DAYS FROM DELIVERY',
      })
    ).toEqual({ dueDate: '2027-02-04', days: 30, from: 'delivery' })
    expect(
      dueDateFromTerms({
        invoiceDate: '2027-01-10',
        deliveredDate: null,
        paymentTerms: '30 days from delivery',
      })
    ).toEqual({ dueDate: '2027-02-09', days: 30, from: 'invoice' })
    expect(
      dueDateFromTerms({ invoiceDate: '2027-01-10', deliveredDate: null, paymentTerms: 'Net 45' })
    ).toMatchObject({ dueDate: '2027-02-24', days: 45 })
    expect(
      dueDateFromTerms({
        invoiceDate: '2027-01-10',
        deliveredDate: null,
        paymentTerms: '100% advance',
      })
    ).toEqual({ dueDate: '2027-01-10', days: 0, from: 'invoice' })
  })
})
