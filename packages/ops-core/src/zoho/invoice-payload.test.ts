import { describe, expect, it } from 'vitest'
import { buildCreditNotePayload, buildInvoicePayload, type InvoiceForZoho } from './invoice-payload'
import { classifyZohoFailure, nextAttemptDelayMs, zohoContentKey, zohoDiff } from './outbox'

const inv: InvoiceForZoho = {
  number: 'INDUS/INV26318',
  date: '2026-12-04',
  dueDate: '2027-02-02',
  currency: 'USD',
  clientPo: 'PO-0001',
  vat: 'standard',
  lines: [
    { description: 'Gate valve 4" class 300', partNumber: 'GV-4-300', qty: '2', rate: '1500.00' },
    { description: 'Not delivered', qty: '0', rate: '10' },
  ],
  advance: { ref: 'INDUS/PI26001', amount: '900.00' },
}
const ctx = {
  customerId: 'c1',
  taxIds: { standard: 't5', zero_rated: 't0' },
  exchangeRate: '3.6725',
}

describe('buildInvoicePayload', () => {
  it('builds the draft with our number, rate, mapped tax and the advance as a negative line', () => {
    const r = buildInvoicePayload(inv, ctx)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.payload).toMatchObject({
      customer_id: 'c1',
      invoice_number: 'INDUS/INV26318',
      currency_code: 'USD',
      exchange_rate: 3.6725,
      reference_number: 'PO-0001',
      due_date: '2027-02-02',
    })
    expect(r.payload.line_items).toEqual([
      {
        name: 'GV-4-300',
        description: 'Gate valve 4" class 300',
        quantity: 2,
        rate: 1500,
        item_order: 1,
        tax_id: 't5',
      },
      {
        name: 'Advance received',
        description: 'Less advance INDUS/PI26001',
        quantity: 1,
        rate: -900,
        item_order: 2,
        tax_id: 't0',
      },
    ])
  })
  it('stops on a missing tax mapping, flagged as a mapping error', () => {
    const r = buildInvoicePayload(inv, { ...ctx, taxIds: {} })
    expect(r).toEqual({
      ok: false,
      error: "Tax rate 'Standard 5%' not found in Zoho",
      mapping: true,
    })
  })
  it('needs the rate when not in AED, and a number and a contact', () => {
    expect(buildInvoicePayload(inv, { ...ctx, exchangeRate: null }).ok).toBe(false)
    expect(
      buildInvoicePayload({ ...inv, currency: 'AED' }, { ...ctx, exchangeRate: null }).ok
    ).toBe(true)
    expect(buildInvoicePayload({ ...inv, number: null }, ctx).ok).toBe(false)
    const r = buildInvoicePayload(inv, { ...ctx, customerId: '' })
    expect(r.ok === false && r.mapping).toBe(true)
  })
})

describe('buildCreditNotePayload', () => {
  it('references the invoice and carries the reason', () => {
    const r = buildCreditNotePayload(
      { ...inv, number: 'INDUS/CN26001', invoiceRef: 'INDUS/INV26318', reason: 'Price correction' },
      ctx
    )
    expect(r.ok && r.payload).toMatchObject({
      creditnote_number: 'INDUS/CN26001',
      reference_number: 'INDUS/INV26318',
      notes: 'Price correction',
    })
    expect(r.ok && r.payload.line_items).toHaveLength(1)
  })
})

describe('outbox rules', () => {
  it('classifies failures', () => {
    expect(classifyZohoFailure({ mapping: true })).toBe('mapping')
    expect(classifyZohoFailure({ status: 401 })).toBe('auth')
    expect(classifyZohoFailure({ code: 'ZOHO_RATE_LIMITED' })).toBe('rate_limit')
    expect(classifyZohoFailure({ zohoCode: 1070 })).toBe('rate_limit')
    expect(classifyZohoFailure({ status: 400, message: 'Tax rate does not exist' })).toBe('mapping')
    expect(classifyZohoFailure({ status: 400, message: 'Invalid date' })).toBe('validation')
    expect(classifyZohoFailure({ status: 503 })).toBe('unknown')
  })
  it('backs off 1, 5, 30, 120 minutes and never retries a mapping or validation error', () => {
    expect([0, 1, 2, 3, 4].map((a) => nextAttemptDelayMs(a, 'unknown'))).toEqual([
      60_000,
      300_000,
      1_800_000,
      7_200_000,
      null,
    ])
    expect(nextAttemptDelayMs(0, 'rate_limit')).toBe(60_000)
    expect(nextAttemptDelayMs(0, 'mapping')).toBeNull()
    expect(nextAttemptDelayMs(0, 'validation')).toBeNull()
    expect(nextAttemptDelayMs(0, 'auth')).toBeNull()
  })
  it('keys content regardless of whitespace and number format, and lists the differences', () => {
    const a = {
      date: '2026-12-04',
      notes: 'Thanks  for the order',
      total: '3000',
      line_items: [{ description: 'x', quantity: 2, rate: '1500' }],
    }
    const b = {
      date: '2026-12-04',
      notes: 'Thanks for the order',
      total: 3000,
      line_items: [{ description: 'x', quantity: '2.00', rate: 1500 }],
    }
    expect(zohoContentKey(a)).toBe(zohoContentKey(b))
    expect(
      zohoDiff(a, {
        ...b,
        notes: 'Edited in Zoho',
        line_items: [{ description: 'x', quantity: 3, rate: 1500 }],
      })
    ).toEqual([
      { field: 'Notes', ours: 'Thanks for the order', theirs: 'Edited in Zoho' },
      { field: 'Line 1 quantity', ours: '2.00', theirs: '3.00' },
    ])
  })
})
