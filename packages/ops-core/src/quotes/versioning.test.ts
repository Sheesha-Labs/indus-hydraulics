import { describe, expect, it } from 'vitest'
import { recipientOutcome } from './coverage'
import { fragmentOf, isDuplicate, isRevision, type QuoteFingerprint } from './versioning'

const base: QuoteFingerprint = {
  supplierId: 'S1',
  rfqId: 'R1',
  supplierRef: 'Q-11',
  fileHash: 'h1',
  contentSha256: 'c1',
  quoteDate: '2026-11-14',
  receivedAt: '2026-11-14T08:00:00Z',
  threadId: 'T1',
  prices: { '6316C3': '412' },
  terms: { incoterm: 'EXW' },
  hasPrices: true,
}

describe('duplicates', () => {
  it.each<[string, Partial<QuoteFingerprint>, boolean]>([
    ['same content hash', { supplierRef: null, fileHash: null }, true],
    ['same ref and file hash', { contentSha256: 'c2' }, true],
    ['same ref, different file', { contentSha256: 'c2', fileHash: 'h2' }, false],
    ['another supplier', { supplierId: 'S2' }, false],
  ])('%s → %s', (_n, patch, want) => {
    expect(isDuplicate({ ...base, ...patch }, base)).toBe(want)
  })
})

describe('revisions', () => {
  const v2 = {
    ...base,
    contentSha256: 'c2',
    fileHash: 'h2',
    quoteDate: '2026-11-17',
    receivedAt: '2026-11-17T08:00:00Z',
  }
  it.each<[string, Partial<QuoteFingerprint>, { askedSinceInThread?: boolean }, boolean]>([
    ['same ref, later, price changed', { prices: { '6316C3': '398' } }, {}, true],
    ['same ref, later, terms changed', { terms: { incoterm: 'CIF' } }, {}, true],
    ['same ref, later, nothing changed', {}, {}, false],
    [
      'reply after a question, new ref, prices changed',
      { supplierRef: 'Q-12', prices: { '6316C3': '398' } },
      { askedSinceInThread: true },
      true,
    ],
    ['new ref without a question', { supplierRef: 'Q-12', prices: { '6316C3': '398' } }, {}, false],
    ['another RFQ', { rfqId: 'R2', prices: { '6316C3': '398' } }, {}, false],
    ['no prices (a fragment)', { hasPrices: false, prices: {} }, {}, false],
  ])('%s → %s', (_n, patch, ctx, want) => {
    expect(isRevision({ ...v2, ...patch }, base, ctx)).toBe(want)
  })
})

describe('fragments', () => {
  const later = {
    ...base,
    contentSha256: 'c3',
    fileHash: null,
    supplierRef: null,
    hasPrices: false,
    prices: {},
    receivedAt: '2026-11-15T08:00:00Z',
  }
  it('lead times, freight, terms within 7 days', () => {
    expect(fragmentOf({ ...later, leadTimes: true, freight: false }, base)).toBe('lead_times')
    expect(fragmentOf({ ...later, leadTimes: false, freight: true }, base)).toBe('freight')
    expect(
      fragmentOf(
        { ...later, terms: { payment: '30 days' }, leadTimes: false, freight: false },
        base
      )
    ).toBe('terms')
  })
  it('not a fragment: prices, too late, another RFQ', () => {
    expect(
      fragmentOf({ ...later, hasPrices: true, leadTimes: true, freight: false }, base)
    ).toBeNull()
    expect(
      fragmentOf(
        { ...later, receivedAt: '2026-11-30T08:00:00Z', leadTimes: true, freight: false },
        base
      )
    ).toBeNull()
    expect(fragmentOf({ ...later, rfqId: 'R2', leadTimes: true, freight: false }, base)).toBeNull()
  })
})

describe('recipientOutcome', () => {
  it.each<[string, Array<{ enquiryLineId: string | null; kind: string }>, string | null]>([
    [
      'all priced',
      [
        { enquiryLineId: 'a', kind: 'exact' },
        { enquiryLineId: 'b', kind: 'alternative' },
      ],
      'quoted',
    ],
    [
      'priced and regretted',
      [
        { enquiryLineId: 'a', kind: 'exact' },
        { enquiryLineId: 'b', kind: 'regret' },
      ],
      'quoted',
    ],
    [
      'one to follow',
      [
        { enquiryLineId: 'a', kind: 'exact' },
        { enquiryLineId: 'b', kind: 'to_follow' },
      ],
      'partial_quote',
    ],
    ['one missing', [{ enquiryLineId: 'a', kind: 'exact' }], 'partial_quote'],
    [
      'all regret',
      [
        { enquiryLineId: 'a', kind: 'regret' },
        { enquiryLineId: 'b', kind: 'regret' },
      ],
      'regretted',
    ],
    ['nothing mapped', [{ enquiryLineId: null, kind: 'exact' }], null],
  ])('%s → %s', (_n, lines, want) => {
    expect(recipientOutcome(['a', 'b'], lines)).toBe(want)
  })
})
