import { describe, expect, it } from 'vitest'
import { cashEffect, computeLineDiffs, computeTermDiffs, orderMargins, weeksBetween } from './index'

const quote = [
  { lineNo: 1, description: 'Trim set 2" CL300', clientPartNo: null, qty: 8, rate: 3940 },
  { lineNo: 4, description: 'Trim set 4" CL600', clientPartNo: null, qty: 12, rate: 7880 },
  { lineNo: 5, description: 'Spring pack DA85', clientPartNo: 'SP-85', qty: 12, rate: 1375 },
  { lineNo: 6, description: 'Positioner HART', clientPartNo: null, qty: 14, rate: 2650 },
]

describe('line differences', () => {
  const po = [
    { position: 1, description: 'Trim set 2 inch CL300', clientPartNo: null, qty: 8, rate: 3940 },
    { position: 2, description: 'Trim set 4" CL600', clientPartNo: null, qty: 10, rate: 7880 },
    { position: 3, description: 'Spring pack', clientPartNo: 'sp-85', qty: 12, rate: 1400 },
    { position: 4, description: 'Gasket kit spiral wound', clientPartNo: null, qty: 2, rate: 90 },
  ]
  const diffs = computeLineDiffs(quote, po, [
    { lineNo: 4, holds: true, minQty: 10, supplier: 'Example Valve Co' },
  ])
  it('matches by part number, position and description, and says what differs', () => {
    expect(diffs.map((d) => [d.lineNo, d.check, d.suggestion])).toEqual([
      [1, 'match', 'match'],
      [4, 'quantity', 'accept'],
      [5, 'rate', 'ask_client'],
      [6, 'not_ordered', 'accept'],
      [null, 'added', 'ask_client'],
    ])
    expect(diffs[1]!.note).toBe(
      'Example Valve Co quoted 12; the price holds at 10 (no break below 10). Accept: supplier PO for 10.'
    )
  })
})

describe('term differences', () => {
  const ours = {
    payment: '30% advance; balance 30 days from invoice',
    incoterm: 'DAP Ruwais',
    deliveryDate: null,
    leadWeeks: 12,
    documents: 'EN 10204 3.1, CoO, test reports',
    inspection: null,
    warranty: '12 months from delivery',
    latePenalty: null,
  }
  const theirs = {
    payment: '30% advance; balance 60 days from invoice',
    incoterm: 'DAP Ruwais',
    deliveryDate: '2026-12-14',
    leadWeeks: null,
    documents: 'EN 10204 3.1, CoO, test reports, TPI at works',
    inspection: null,
    warranty: null,
    latePenalty: { ratePctPerWeek: 0.5, capPct: 5, text: '0.5% per week, max 5% of order value' },
  }
  it('suggests a resolution for each term', () => {
    const t = computeTermDiffs(ours, theirs, '2026-09-21')
    expect(t.map((x) => [x.term, x.match, x.suggestion])).toEqual([
      ['payment', false, 'accept'],
      ['delivery', true, 'match'],
      ['late_delivery', false, 'owner_decision'],
      ['documents', true, 'match'],
      ['warranty', false, 'ours_applies'],
    ])
    expect(t[1]!.sub).toBe('2026-12-14 is 12 weeks from the PO')
  })
  it('counts weeks', () => {
    expect(weeksBetween('2026-09-21', '2026-12-14')).toBe(12)
  })
})

describe('order margins and cash', () => {
  it('computes as quoted, as ordered and the worst case with the penalty', () => {
    const m = orderMargins({
      asQuotedPct: 15.2,
      lines: [
        { qty: 10, rate: 100, landedUnit: 85 },
        { qty: 5, rate: 200, landedUnit: 160 },
      ],
      penaltyCapPct: 5,
    })
    // revenue 2,000; landed 1,650; GP 350 = 17.5%; penalty 100 → 12.5%
    expect(m).toEqual({
      asQuoted: 15.2,
      asOrdered: 17.5,
      worstCase: 12.5,
      revenue: 2000,
      maxPenalty: 100,
    })
    expect(
      orderMargins({
        asQuotedPct: null,
        lines: [{ qty: 1, rate: null, landedUnit: 1 }],
        penaltyCapPct: null,
      }).asOrdered
    ).toBeNull()
  })
  it('states the cash effect of a longer balance', () => {
    expect(
      cashEffect({
        oursDays: 30,
        theirsDays: 60,
        advancePct: 30,
        orderValue: 229_714,
        currency: 'USD',
      })?.text
    ).toBe('Cash: 30 more days on USD 160.8k')
    expect(
      cashEffect({
        oursDays: 60,
        theirsDays: 30,
        advancePct: 30,
        orderValue: 1000,
        currency: 'USD',
      })
    ).toBeNull()
  })
})
