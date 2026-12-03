import { describe, expect, it } from 'vitest'
import { createClientSafeQuotation, type QuotationInput } from '../document/safe'
import { buildEstimatePayload } from './estimate-payload'

const base: QuotationInput = {
  number: 'INDUS/Q26941',
  date: '2026-11-20',
  currency: 'AED',
  billTo: { label: 'Bill to', name: 'Sample Client LLC', lines: ['Dubai'] },
  clientRef: 'PR-1001',
  lines: [
    {
      lineNo: 1,
      partNumber: 'HP-100',
      description: 'Hose assembly 1/2in',
      qty: '10',
      uom: 'pcs',
      rate: '125.50',
      vat: 'standard',
      state: 'priced',
    },
    { lineNo: 2, description: 'Gauge', qty: '2', uom: 'pcs', state: 'price_to_follow' },
    {
      lineNo: 3,
      description: 'Valve',
      qty: '1',
      uom: 'pcs',
      state: 'not_quoted',
      note: 'obsolete',
    },
  ],
}
const ctx = { customerId: 'z-cust-1', taxIds: { standard: 'tax-5', zero_rated: 'tax-0' } }

describe('buildEstimatePayload', () => {
  it('AED: number verbatim, priced lines only, tax id mapped, no exchange rate', () => {
    const r = buildEstimatePayload(createClientSafeQuotation(base), ctx)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.payload).toMatchObject({
      customer_id: 'z-cust-1',
      estimate_number: 'INDUS/Q26941',
      currency_code: 'AED',
      reference_number: 'PR-1001',
    })
    expect(r.payload.exchange_rate).toBeUndefined()
    expect(r.payload.line_items).toEqual([
      {
        name: 'HP-100',
        description: 'Hose assembly 1/2in',
        quantity: 10,
        rate: 125.5,
        unit: 'pcs',
        item_order: 1,
        tax_id: 'tax-5',
      },
    ])
  })

  it('USD carries the locked CBUAE exchange rate; a revision keeps its -R2', () => {
    const q = createClientSafeQuotation({
      ...base,
      number: 'INDUS/Q26941-R2',
      revision: 2,
      currency: 'usd',
    })
    const r = buildEstimatePayload(q, { ...ctx, exchangeRate: '3.6725' })
    expect(r.ok && r.payload).toMatchObject({
      estimate_number: 'INDUS/Q26941-R2',
      currency_code: 'USD',
      exchange_rate: 3.6725,
    })
    expect(buildEstimatePayload(q, ctx)).toEqual({
      ok: false,
      error: 'No CBUAE rate locked for USD.',
    })
  })

  it('refuses an unmapped tax, a missing number, a non-INDUS/Q number and nothing priced', () => {
    expect(
      buildEstimatePayload(createClientSafeQuotation(base), { customerId: 'c', taxIds: {} })
    ).toEqual({
      ok: false,
      error: 'No Zoho tax mapped for standard.',
    })
    expect(buildEstimatePayload(createClientSafeQuotation({ ...base, number: null }), ctx).ok).toBe(
      false
    )
    expect(
      buildEstimatePayload(createClientSafeQuotation({ ...base, number: 'INDUS/PO2611-01' }), ctx)
        .ok
    ).toBe(false)
    const none = createClientSafeQuotation({ ...base, lines: [base.lines[1]!] })
    expect(buildEstimatePayload(none, ctx)).toEqual({
      ok: false,
      error: 'The quotation has no priced line.',
    })
  })

  it('discount and freight become an entity-level discount and an adjustment', () => {
    const r = buildEstimatePayload(
      createClientSafeQuotation({ ...base, discount: '50', freight: '120' }),
      ctx
    )
    expect(r.ok && r.payload).toMatchObject({
      discount: 50,
      discount_type: 'entity_level',
      adjustment: 120,
      adjustment_description: 'Freight',
    })
  })

  it('no supplier field is reachable: the ClientSafe factory refuses one', () => {
    // @ts-expect-error supplierName is `never` on a client document input.
    expect(() => createClientSafeQuotation({ ...base, supplierName: 'Example Valve Co' })).toThrow(
      'supplierName'
    )
  })
})
