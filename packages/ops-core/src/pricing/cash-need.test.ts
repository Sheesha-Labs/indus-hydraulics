import { describe, expect, it } from 'vitest'
import { advanceFromTerms, cashNeed, clientPayDays } from './cash-need'

describe('cashNeed (board 154)', () => {
  it('two suppliers costing AED 80,000 each at 30% with PO; client pays 30 days after delivery', () => {
    const c = cashNeed({
      supplierLines: [
        { supplierId: 'A', costAed: '50000', advancePct: 30, advanceDue: 'with_po' },
        { supplierId: 'A', costAed: '30000', advancePct: 30, advanceDue: 'with_po' },
        { supplierId: 'B', costAed: '80000', advancePct: 30, advanceDue: 'with_po' },
        { supplierId: 'C', costAed: '20000', advancePct: 0, advanceDue: 'none' },
      ],
      clientAdvancePct: 0,
      clientPaysDaysAfterDelivery: 30,
    })
    expect(c.aed).toBe('48000.00')
    expect(c.bySupplier.map((b) => [b.supplierId, b.aed])).toEqual([
      ['A', '24000.00'],
      ['B', '24000.00'],
    ])
    expect(c.sentence).toBe(
      'AED 48,000: two suppliers 30% with PO; client pays 30 days after delivery'
    )
  })

  it('a client advance offsets it, never below zero', () => {
    const c = cashNeed({
      supplierLines: [
        { supplierId: 'A', costAed: '10000', advancePct: 50, advanceDue: 'before_shipment' },
      ],
      clientAdvancePct: 30,
      sellTotalAed: '20000',
      clientPaysDaysAfterDelivery: null,
    })
    expect(c.aed).toBe('0.00')
    expect(c.sentence).toBe('AED 0: one supplier 50% before shipment; client pays 30% with its PO')
  })
})

describe('terms text', () => {
  it.each([
    ['30% advance with PO, balance before shipment', { pct: 30, due: 'with_po' }],
    ['50% before shipment', { pct: 50, due: 'before_shipment' }],
    ['100% against proforma', { pct: 100, due: 'with_po' }],
    ['Net 30 days', { pct: 0, due: 'none' }],
    [null, { pct: 0, due: 'none' }],
  ] as const)('%s', (text, out) => {
    expect(advanceFromTerms(text)).toEqual(out)
  })

  it('client pay days', () => {
    expect(clientPayDays('Payment 30 days from delivery')).toBe(30)
    expect(clientPayDays('Cash against delivery')).toBe(0)
    expect(clientPayDays('LC at sight')).toBeNull()
  })
})
