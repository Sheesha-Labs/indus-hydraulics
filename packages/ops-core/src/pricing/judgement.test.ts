import { describe, expect, it } from 'vitest'
import {
  alternativeOptions,
  belowFloorOptions,
  creditOptions,
  discountOptions,
  quotationMarginAfter,
  targetOptions,
} from './judgement'

describe('judgement calls (board 107)', () => {
  it('below floor: 3,231.71 at 9.8%, 3,312.50 at 12%, quotation margin 17.0% after', () => {
    const o = belowFloorOptions({
      lineNo: 4,
      enquiryLineId: 'l4',
      currency: 'USD',
      landedUnit: '2915.00',
      qty: '6',
      proposedPct: '9.8',
      floorPct: 12,
      hardMinPct: 5,
      rule: null,
      others: { sell: '139608.00', landed: '114478.56' },
      supplier: { name: 'Example Valve Co', supplierQuoteLineId: 'sq' },
    })
    expect(o.map((x) => x.key)).toEqual(['approve_at', 'keep_floor', 'ask_supplier'])
    expect(o[0]!.consequence).toBe(
      'USD 3,231.71 ea; quotation margin 17%; logged as an exception on this client'
    )
    expect(o[1]!.consequence).toBe('USD 3,312.50 ea')
    expect(
      quotationMarginAfter(
        { sell: '139608.00', landed: '114478.56' },
        { rate: '3231.71', landedUnit: '2915.00', qty: '6' }
      )
    ).toBe('17.0000')
  })

  it('never below the hard minimum', () => {
    const o = belowFloorOptions({
      lineNo: 1,
      enquiryLineId: 'l1',
      currency: 'AED',
      landedUnit: '100',
      qty: '1',
      proposedPct: '2',
      floorPct: 12,
      hardMinPct: 5,
      rule: null,
      others: { sell: '0', landed: '0' },
    })
    expect(o[0]!.label).toBe('Approve at 5%')
  })

  it('discount: give 3% (margin before → after), offer half, decline', () => {
    const o = discountOptions({
      discountPct: '3',
      currency: 'USD',
      sell: '100000',
      landed: '83800',
      lines: [{ enquiryLineId: 'a', rate: '100.00' }],
      clientName: 'Sample Client LLC',
      hardMinPct: 5,
    })
    expect(o.map((x) => x.key)).toEqual(['give', 'offer_half', 'decline'])
    expect(o[0]!.consequence).toBe('Margin 16.2% → 13.6%; every line repriced')
    expect(o[0]!.effect).toEqual({
      type: 'reprice_lines',
      lines: [{ enquiryLineId: 'a', rate: '97.00' }],
    })
    expect(o[1]!.label).toBe('Offer 1.5%')
  })

  it('target price: meeting it below the hard minimum is not offered', () => {
    const r = targetOptions({
      currency: 'AED',
      hardMinPct: 5,
      rule: null,
      lines: [
        { lineNo: 2, enquiryLineId: 'l2', ours: '120.00', target: '101.00', landedUnit: '100.00' },
      ],
    })
    expect(r.refused).toEqual([2])
    expect(r.options.map((o) => o.key)).toEqual(['halfway', 'decline'])
  })

  it('credit terms and alternative make', () => {
    expect(
      creditOptions({
        currentDays: 30,
        askedDays: 60,
        overdue: { ref: 'INV-1', days: 18 },
        avgDaysToPay: 41,
        exposureAed: '412000',
      }).map((o) => [o.key, o.consequence])
    ).toEqual([
      ['keep', 'Drafts a reply keeping the payment terms'],
      ['after_paid', 'INV-1 is 18 days overdue; drafts the reply with the condition'],
      ['grant', 'Cash exposure up to AED 412,000 (from the client record)'],
    ])
    expect(
      alternativeOptions({
        lineNo: 3,
        enquiryLineId: 'l3',
        asked: 'PT-220',
        offered: 'PX-400',
      }).map((o) => o.key)
    ).toEqual(['quote_alternative', 'ask_client', 'decline'])
  })
})
