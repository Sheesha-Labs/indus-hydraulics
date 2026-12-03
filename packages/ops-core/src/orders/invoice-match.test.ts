import { describe, expect, it } from 'vitest'
import { matchSupplierInvoice } from './invoice-match'

const poLines = [
  { position: 1, qty: '10', unitPrice: '5000' },
  { position: 2, qty: '4', unitPrice: '13270' },
]
const PO_TOTAL = '103080'
const lines = poLines.map((p) => ({ poLineRef: p.position, qty: p.qty, unitPrice: p.unitPrice }))

describe('matchSupplierInvoice (board 200)', () => {
  it('matches an invoice that repeats the PO', () => {
    expect(
      matchSupplierInvoice({
        poLines,
        poTotal: PO_TOTAL,
        poCurrency: 'EUR',
        invoice: { currency: 'EUR', lines, charges: [], total: PO_TOTAL },
      })
    ).toMatchObject({
      status: 'matched',
      lineDeltas: [],
      unagreedCharges: [],
      totalDelta: '0.0000',
    })
  })
  it('the board fixture: EUR 104,180 against EUR 103,080, an alloy surcharge not on the PO', () => {
    const m = matchSupplierInvoice({
      poLines,
      poTotal: PO_TOTAL,
      poCurrency: 'EUR',
      invoice: {
        currency: 'EUR',
        lines,
        charges: [{ label: 'Alloy surcharge', amount: '1100' }],
        total: '104180',
      },
    })
    expect(m).toMatchObject({
      status: 'mismatch',
      lineDeltas: [],
      unagreedCharges: [{ label: 'Alloy surcharge', amount: '1100' }],
      totalDelta: '1100.0000',
      sentence: '+EUR 1,100',
    })
  })
  it('an agreed charge is not a mismatch; a quantity delta is', () => {
    expect(
      matchSupplierInvoice({
        poLines,
        poTotal: '103580',
        poCurrency: 'EUR',
        agreedCharges: ['packing'],
        invoice: {
          currency: 'EUR',
          lines,
          charges: [{ label: 'Packing', amount: '500' }],
          total: '103580',
        },
      }).status
    ).toBe('matched')
    const q = matchSupplierInvoice({
      poLines,
      poTotal: PO_TOTAL,
      poCurrency: 'EUR',
      invoice: {
        currency: 'EUR',
        lines: [{ poLineRef: 1, qty: '9', unitPrice: '5000' }, lines[1]!],
        charges: [],
        total: '98080',
      },
    })
    expect(q.status).toBe('mismatch')
    expect(q.lineDeltas).toEqual([{ position: 1, qtyDelta: '-1.0000', amountDelta: '-5000.0000' }])
    expect(q.sentence).toBe('−EUR 5,000')
  })
  it('a cent of rounding on a line is tolerated, not more', () => {
    const ok = matchSupplierInvoice({
      poLines: [{ position: 1, qty: '3', unitPrice: '33.3333' }],
      poTotal: '99.9999',
      poCurrency: 'USD',
      invoice: {
        currency: 'USD',
        lines: [{ poLineRef: 1, qty: '3', unitPrice: '33.3366' }],
        charges: [],
        total: '100',
      },
    })
    expect(ok.status).toBe('matched')
    const off = matchSupplierInvoice({
      poLines: [{ position: 1, qty: '3', unitPrice: '33.3333' }],
      poTotal: '99.9999',
      poCurrency: 'USD',
      invoice: {
        currency: 'USD',
        lines: [{ poLineRef: 1, qty: '3', unitPrice: '33.35' }],
        charges: [],
        total: '100.05',
      },
    })
    expect(off.status).toBe('mismatch')
  })
  it('another currency never matches', () => {
    expect(
      matchSupplierInvoice({
        poLines,
        poTotal: PO_TOTAL,
        poCurrency: 'EUR',
        invoice: { currency: 'USD', lines, charges: [], total: PO_TOTAL },
      }).currencyMismatch
    ).toBe(true)
  })
})
