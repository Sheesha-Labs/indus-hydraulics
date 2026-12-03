import { describe, expect, it } from 'vitest'
import { fxDrift } from './fx-drift'
import { expirySentence, validityGap, type SourceQuote } from './gap'

const q = (o: Partial<SourceQuote>): SourceQuote => ({
  supplierQuoteId: 'a',
  supplier: 'Example Valve Co',
  ref: 'Q-1',
  validUntil: '2026-12-20',
  holdStatus: 'none',
  holdRequestedAt: null,
  maxValidityDays: null,
  lineNos: [1],
  ...o,
})

describe('validityGap', () => {
  it('finds the short ones and the earliest lapse', () => {
    const g = validityGap(
      '2027-01-02',
      [
        q({ supplierQuoteId: 'a', validUntil: '2026-12-26', lineNos: [1, 2] }),
        q({
          supplierQuoteId: 'b',
          supplier: 'Sample Gasket Co',
          validUntil: '2026-12-15',
          lineNos: [3],
          holdStatus: 'asked',
          holdRequestedAt: '2026-12-03T05:00:00Z',
        }),
        q({ supplierQuoteId: 'c', validUntil: '2027-01-30', lineNos: [4], holdStatus: 'extended' }),
        q({ supplierQuoteId: 'd', validUntil: null, lineNos: [5] }),
      ],
      6
    )
    expect(g.rows.map((r) => [r.supplierQuoteId, r.status, r.gapDays])).toEqual([
      ['a', 'short', 7],
      ['b', 'asked', 18],
      ['c', 'extended', 0],
      ['d', 'unknown', 0],
    ])
    expect(g.rows[0]!.label).toBe('7 days short')
    expect(g.rows[1]!.label).toBe('Asked 3 Dec · 18 days short')
    expect(g.rows[2]!.label).toBe('Extended to 30 Jan')
    expect(g.linesAtRisk).toEqual([1, 2, 3])
    expect(g.earliest).toEqual({
      supplier: 'Sample Gasket Co',
      validUntil: '2026-12-15',
      daysBefore: 18,
    })
    expect(expirySentence(g, 'INDUS/Q26941')).toBe(
      'INDUS/Q26941 is valid to 2 Jan, but prices on 3 of its 6 priced lines expire earlier. The earliest is Sample Gasket Co on 15 Dec, 18 days before.'
    )
  })
  it('says nothing when every price outlives ours', () => {
    const g = validityGap('2026-12-10', [q({})], 1)
    expect(g.short).toEqual([])
    expect(expirySentence(g, null)).toBeNull()
  })
})

describe('fxDrift', () => {
  it('reads the drift against the tolerance', () => {
    const d = fxDrift(
      [
        { currency: 'EUR', rateToAed: 4 },
        { currency: 'USD', rateToAed: 3.6725 },
        { currency: 'AED', rateToAed: 1 },
      ],
      { EUR: '4.032', USD: '3.6725' },
      2
    )
    expect(d.map((x) => x.sentence)).toEqual([
      'EUR is +0.8% since the quotes were logged, within the 2% tolerance',
      'USD is +0.0% since the quotes were logged, within the 2% tolerance',
    ])
    expect(fxDrift([{ currency: 'EUR', rateToAed: 4 }], { EUR: 3.9 }, 2)[0]).toMatchObject({
      driftPct: -2.5,
      within: false,
    })
  })
})
