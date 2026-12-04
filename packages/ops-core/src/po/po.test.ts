import { describe, expect, it } from 'vitest'
import {
  detectRepeatOrder,
  matchPoToQuotation,
  receiptFindings,
  verifyClientPo,
  type QuotationCandidate,
} from './index'

const Q = (
  id: string,
  number: string,
  over: Partial<QuotationCandidate> = {}
): QuotationCandidate => ({
  id,
  enquiryId: `e-${id}`,
  number,
  status: 'sent',
  supersededById: null,
  clientId: 'c1',
  clientRef: null,
  enquiryRef: 'ENQ-2026-0419',
  ...over,
})

describe('matching a PO to its quotation', () => {
  const r1 = Q('a', 'INDUS/Q27001', { supersededById: 'b', status: 'superseded', enquiryId: 'e1' })
  const r2 = Q('b', 'INDUS/Q27001-R2', { enquiryId: 'e1' })
  const other = Q('c', 'INDUS/Q27050', {
    enquiryId: 'e2',
    clientRef: 'SCL/MM/26-0042',
    enquiryRef: 'ENQ-2026-0500',
  })
  const all = [r1, r2, other]

  it('takes an INDUS/Q number written in the PO', () => {
    expect(
      matchPoToQuotation({
        text: 'Our PO against your INDUS/Q27050',
        threadEnquiryId: null,
        senderClientId: null,
        candidates: all,
      })
    ).toMatchObject({
      kind: 'matched',
      quotationId: 'c',
      confidence: 'sure',
      flags: [],
    })
  })
  it('moves a cited old revision to the latest one, flagged', () => {
    expect(
      matchPoToQuotation({
        text: 'Ref: INDUS/Q27001',
        threadEnquiryId: null,
        senderClientId: null,
        candidates: all,
      })
    ).toMatchObject({
      kind: 'matched',
      quotationId: 'b',
      flags: ['references_superseded'],
      cited: 'INDUS/Q27001',
    })
  })
  it('falls back to the thread, the client ref, then the ENQ ref', () => {
    expect(
      matchPoToQuotation({
        text: 'Please find our PO',
        threadEnquiryId: 'e1',
        senderClientId: null,
        candidates: all,
      })
    ).toMatchObject({ kind: 'matched', quotationId: 'b' })
    expect(
      matchPoToQuotation({
        text: 'PO for SCL/MM/26-0042',
        threadEnquiryId: null,
        senderClientId: 'c1',
        candidates: all,
      })
    ).toMatchObject({ kind: 'matched', quotationId: 'c', confidence: 'likely' })
    expect(
      matchPoToQuotation({
        text: 'PO for ENQ-2026-0500',
        threadEnquiryId: null,
        senderClientId: null,
        candidates: all,
      })
    ).toMatchObject({ kind: 'matched', quotationId: 'c' })
  })
  it('is Unsure when two quotations are cited, and none when nothing points at one', () => {
    expect(
      matchPoToQuotation({
        text: 'INDUS/Q27001-R2 and INDUS/Q27050',
        threadEnquiryId: null,
        senderClientId: null,
        candidates: all,
      }).kind
    ).toBe('unsure')
    expect(
      matchPoToQuotation({
        text: 'Please quote for 10 valves',
        threadEnquiryId: null,
        senderClientId: null,
        candidates: all,
      }).kind
    ).toBe('none')
  })
})

describe('repeat orders', () => {
  it('finds the earlier PO number', () => {
    expect(detectRepeatOrder('Please supply as per PO 4410, same quantities.')).toBe('4410')
    expect(
      detectRepeatOrder('This is a repeat of our previous purchase order no. SCL-PO-0091.')
    ).toBe('SCL-PO-0091')
    expect(detectRepeatOrder('Same as our order #A-1203')).toBe('A-1203')
    expect(detectRepeatOrder('Repeat order: PO 7788 please')).toBe('7788')
    expect(detectRepeatOrder('Please quote for spares; we will issue a PO later.')).toBeNull()
  })
})

describe('the PO receipt carries no terms', () => {
  it('passes the receipt sentence', () => {
    expect(
      receiptFindings(
        'Thank you, we have received your purchase order SCL-PO-1 and will confirm it within 1 working day.'
      )
    ).toEqual([])
  })
  it('refuses amounts, Incoterms, payment terms and delivery promises', () => {
    expect(receiptFindings('Total USD 12,000.00').map((f) => f.what)).toEqual(['an amount'])
    expect(receiptFindings('Delivery DAP Jebel Ali')[0]?.what).toBe('an Incoterm')
    expect(
      receiptFindings('30% advance, balance 60 days from invoice').map((f) => f.what)
    ).toContain('payment terms')
    expect(receiptFindings('We will deliver within 6 weeks.').map((f) => f.what)).toContain(
      'a delivery promise'
    )
  })
})

describe('verifying what the model read', () => {
  const doc = `PURCHASE ORDER No. SCL-PO-0042 Date: 05/01/2031
Item 1  Ball valve 2" Class 300  Qty 8  Unit price 410.00
Payment: 30 days from invoice
Late delivery penalty 0.5% per week, max 5%`
  it('keeps quoted values and drops the rest', () => {
    const v = verifyClientPo(
      {
        isPurchaseOrder: true,
        poNumber: { value: 'SCL-PO-0042', quote: 'PURCHASE ORDER No. SCL-PO-0042' },
        poDate: { value: '2031-01-05', quote: 'Date: 05/01/2031' },
        currency: { value: 'USD', quote: 'Prices in USD' },
        quotationRefs: ['INDUS/Q27001'],
        lines: [
          {
            position: 1,
            clientPartNo: null,
            description: 'Ball valve 2" Class 300',
            qty: 8,
            uom: 'EA',
            rate: 410,
            quote: 'Ball valve 2" Class 300  Qty 8',
          },
          {
            position: 2,
            clientPartNo: null,
            description: 'Invented',
            qty: 1,
            uom: null,
            rate: 1,
            quote: 'not in the document',
          },
        ],
        terms: {
          payment: { value: '30 days from invoice', quote: 'Payment: 30 days from invoice' },
          deliveryDate: null,
          incoterm: null,
          latePenalty: {
            value: { ratePctPerWeek: 0.5, capPct: 5, text: '0.5% per week, max 5%' },
            quote: 'Late delivery penalty 0.5% per week, max 5%',
          },
          documents: null,
          inspection: null,
          warranty: null,
        },
        authoriser: null,
      },
      doc
    )
    expect(v.poNumber).toBe('SCL-PO-0042')
    expect(v.currency).toBeNull()
    expect(v.lines).toHaveLength(1)
    expect(v.terms.latePenalty?.capPct).toBe(5)
    expect(v.quotationRefs).toEqual([])
    expect(v.dropped).toEqual(['line 2', 'currency'])
  })
})
