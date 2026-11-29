import { describe, expect, it } from 'vitest'
import {
  askCurrency,
  coverageLabel,
  EXCLUDED_BLOCKED,
  EXCLUDED_NO_CONTACT,
  geographyFit,
  replyRateScore,
  replyRecord,
  replySpeedScore,
  scoreCandidate,
  SHORTLIST_WEIGHTS,
  shortlistForGroup,
  type GroupNeed,
  type SupplierFacts,
} from '.'

/** S12-T03 · supplier scoring and shortlists. Neutral names only. */
const need: GroupNeed = {
  tradeId: 'bearings',
  tradeName: 'Bearings',
  brands: ['SKF'],
  partNos: ['6316-C3'],
  requiredCerts: [],
  destinationCountry: 'AE',
}

const facts = (over: Partial<SupplierFacts> = {}): SupplierFacts => ({
  supplierId: over.name ?? 's',
  name: 'Example Bearing Co',
  type: 'distributor',
  tier: 'approved',
  country: 'AE',
  quotesCurrency: null,
  lineCardMatches: [],
  pastQuotes: [],
  recipientsLast12m: [],
  hasVerifiedContact: true,
  certifications: [],
  ...over,
})

const r = (sent: string, replied: string | null, quoted = !!replied, excluded = false) => ({
  sentAt: sent,
  repliedAt: replied,
  quoted,
  excludedFromStats: excluded,
})

describe('weights and components (adapted from the website scorer)', () => {
  it('weights sum to 100', () => {
    expect(Object.values(SHORTLIST_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100)
  })

  it('reply rate is damped: 1 of 1 is below 8 of 10; untried is neutral', () => {
    expect(replyRateScore(1, 1)).toBeLessThan(replyRateScore(10, 8))
    expect(replyRateScore(0, 0)).toBe(0.3)
    expect(replyRateScore(2, 5)).toBe(0.5)
  })

  it('reply speed and geography bands', () => {
    expect([
      replySpeedScore(null),
      replySpeedScore(0.2),
      replySpeedScore(2),
      replySpeedScore(4),
      replySpeedScore(9),
    ]).toEqual([0.3, 1, 0.8, 0.5, 0.2])
    expect([
      geographyFit('ae', 'AE'),
      geographyFit('SA', 'AE'),
      geographyFit('JP', 'AE'),
      geographyFit('BR', 'AE'),
      geographyFit(null, 'AE'),
    ]).toEqual([1, 0.8, 0.5, 0.3, 0.3])
  })

  it('the reply record leaves withdrawn RFQs out and takes the median days', () => {
    const f = facts({
      recipientsLast12m: [
        r('2026-11-01T06:00:00Z', '2026-11-01T10:00:00Z'),
        r('2026-11-02T06:00:00Z', '2026-11-04T06:00:00Z'),
        r('2026-11-03T06:00:00Z', null, false),
        r('2026-11-04T06:00:00Z', '2026-11-04T07:00:00Z', true, true),
      ],
    })
    expect(replyRecord(f)).toEqual({ asked: 3, quoted: 2, medianDays: (4 / 24 + 2) / 2 })
    expect(
      replyRecord(facts({ recipientsLast12m: [r('2026-11-01T06:00:00Z', '2026-11-04T06:00:00Z')] }))
        .medianDays
    ).toBe(3)
  })
})

describe('hard filters', () => {
  it('a blocked supplier is excluded, never scored', () => {
    expect(scoreCandidate(facts({ tier: 'blocked' }), need)).toMatchObject({
      score: 0,
      excluded: EXCLUDED_BLOCKED,
    })
  })
  it('no verified contact is excluded with the worded reason', () => {
    expect(scoreCandidate(facts({ hasVerifiedContact: false }), need).excluded).toBe(
      EXCLUDED_NO_CONTACT
    )
  })
  it('a missing certification excludes', () => {
    expect(scoreCandidate(facts(), { ...need, requiredCerts: ['3.1 MTC'] }).excluded).toBe(
      'Cannot certify 3.1 MTC.'
    )
    expect(
      scoreCandidate(facts({ certifications: ['3.1 mtc'] }), {
        ...need,
        requiredCerts: ['3.1 MTC'],
      }).excluded
    ).toBeNull()
  })
})

describe('reasons people can read', () => {
  it('"quoted 3 of 4 · same day", the line-card brand, local stock', () => {
    const s = scoreCandidate(
      facts({
        lineCardMatches: [{ tradeId: 'bearings', brand: 'SKF' }],
        recipientsLast12m: [
          r('2026-11-01T06:00:00Z', '2026-11-01T09:00:00Z'),
          r('2026-11-02T06:00:00Z', '2026-11-02T09:00:00Z'),
          r('2026-11-03T06:00:00Z', '2026-11-03T09:00:00Z'),
          r('2026-11-04T06:00:00Z', null, false),
        ],
      }),
      need
    )
    expect(s.reasons).toEqual(['lists SKF on line card', 'quoted 3 of 4 · same day', 'local stock'])
  })
  it('trade on the line card, a past quote of the part, days to reply', () => {
    const s = scoreCandidate(
      facts({
        country: 'JP',
        lineCardMatches: [{ tradeId: 'bearings', brand: null }],
        pastQuotes: [
          { partNoNorm: '6316C3', tradeId: 'bearings', quotedAt: '2026-06-01T00:00:00Z' },
        ],
        recipientsLast12m: [r('2026-11-01T06:00:00Z', '2026-11-03T06:00:00Z')],
      }),
      need
    )
    expect(s.reasons).toEqual([
      'Bearings on line card',
      'quoted 6316C3 before',
      'quoted 1 of 1 · 2 days',
    ])
  })
  it('past quotes in the trade, or the tier when nothing else speaks for it', () => {
    expect(
      scoreCandidate(
        facts({
          country: 'DE',
          pastQuotes: [{ partNoNorm: 'X', tradeId: 'bearings', quotedAt: '2026-01-01T00:00:00Z' }],
        }),
        need
      ).reasons
    ).toEqual(['1 past quote in Bearings'])
    expect(scoreCandidate(facts({ country: 'DE', tier: 'contact_only' }), need).reasons).toEqual([
      'contact only supplier',
    ])
    expect(
      scoreCandidate(facts({ country: 'DE' }), { ...need, tradeId: null }).components.trade
    ).toBe(0)
  })
})

describe('shortlistForGroup', () => {
  const card = { lineCardMatches: [{ tradeId: 'bearings', brand: null }] }
  const pool = [
    facts({
      supplierId: 'a',
      name: 'Example Bearing Co',
      lineCardMatches: [{ tradeId: 'bearings', brand: 'SKF' }],
    }),
    facts({
      supplierId: 'b',
      name: 'Sample Seiki Co.',
      country: 'JP',
      quotesCurrency: 'jpy',
      lineCardMatches: [{ tradeId: 'bearings', brand: null }],
    }),
    facts({
      supplierId: 'c',
      name: 'Example Hengtai Co.',
      country: 'CN',
      tier: 'trial',
      lineCardMatches: [{ tradeId: 'bearings', brand: null }],
    }),
    facts({
      supplierId: 'd',
      name: 'Sample Blocked FZE',
      tier: 'blocked',
      lineCardMatches: [{ tradeId: 'bearings', brand: null }],
    }),
    facts({
      supplierId: 'e',
      name: 'Sample Stockist FZE',
      hasVerifiedContact: false,
      lineCardMatches: [{ tradeId: null, brand: 'skf' }],
    }),
    facts({
      supplierId: 'f',
      name: 'Unrelated Valve Co',
      lineCardMatches: [{ tradeId: 'valves', brand: null }],
    }),
  ]

  it('ranks the eligible, excludes with reasons, asks the right currency', () => {
    const s = shortlistForGroup(pool, need, 5)
    expect(s.picked.map((p) => [p.name, p.currency.code])).toEqual([
      ['Example Bearing Co', 'AED'],
      ['Sample Seiki Co.', 'JPY'],
      ['Example Hengtai Co.', 'USD'],
    ])
    expect(s.excluded).toEqual([
      { supplierId: 'd', name: 'Sample Blocked FZE', reason: EXCLUDED_BLOCKED },
      { supplierId: 'e', name: 'Sample Stockist FZE', reason: EXCLUDED_NO_CONTACT },
    ])
  })

  it('a supplier with no evidence for the group is not a candidate; past quotes count as evidence', () => {
    expect(
      shortlistForGroup(pool, need, 5).picked.some((p) => p.name === 'Unrelated Valve Co')
    ).toBe(false)
    const quoted = facts({
      supplierId: 'q',
      name: 'Quoted Before Co',
      pastQuotes: [{ partNoNorm: '6316c3', tradeId: null, quotedAt: '2026-01-01T00:00:00Z' }],
    })
    expect(shortlistForGroup([quoted], need, 5).picked.map((p) => p.name)).toEqual([
      'Quoted Before Co',
    ])
    const inTrade = facts({
      supplierId: 't',
      name: 'Trade Quote Co',
      pastQuotes: [{ partNoNorm: null, tradeId: 'bearings', quotedAt: '2026-01-01T00:00:00Z' }],
    })
    expect(shortlistForGroup([inTrade], { ...need, tradeId: null }, 5).picked).toEqual([])
    expect(shortlistForGroup([inTrade], need, 5).picked).toHaveLength(1)
  })

  it('respects the cap and breaks ties by name', () => {
    const twins = [
      facts({ supplierId: 'z', name: 'Zeta Example', ...card }),
      facts({ supplierId: 'y', name: 'Alpha Example', ...card }),
    ]
    expect(shortlistForGroup(twins, need, 1).picked.map((p) => p.name)).toEqual(['Alpha Example'])
    expect(shortlistForGroup(twins, need, 0).picked).toEqual([])
    const same = [
      facts({ supplierId: '2', name: 'Same', ...card }),
      facts({ supplierId: '1', name: 'Same', ...card }),
    ]
    expect(shortlistForGroup(same, need, 2).picked.map((p) => p.supplierId)).toEqual(['1', '2'])
  })

  it('a destination change flips the local-stock bonus', () => {
    const uae = facts({ supplierId: 'u', name: 'UAE Example', country: 'AE', ...card })
    const sa = facts({ supplierId: 's', name: 'Saudi Example', country: 'SA', ...card })
    expect(shortlistForGroup([uae, sa], need, 2).picked[0]!.name).toBe('UAE Example')
    expect(
      shortlistForGroup([uae, sa], { ...need, destinationCountry: 'SA' }, 2).picked[0]!.name
    ).toBe('Saudi Example')
  })

  it('currency rule table', () => {
    expect(askCurrency({ country: 'AE', quotesCurrency: 'USD' })).toEqual({
      code: 'AED',
      reason: 'UAE supplier: AED, no port',
      askPort: false,
    })
    expect(askCurrency({ country: 'JP', quotesCurrency: 'JPY' }).code).toBe('JPY')
    expect(askCurrency({ country: 'CN', quotesCurrency: null })).toEqual({
      code: 'USD',
      reason: 'USD with the port of loading',
      askPort: true,
    })
    expect(askCurrency({ country: null, quotesCurrency: null }).code).toBe('USD')
  })

  it('coverage labels', () => {
    expect([coverageLabel(0), coverageLabel(1), coverageLabel(2), coverageLabel(-1)]).toEqual([
      'uncovered',
      'thin',
      'covered',
      'uncovered',
    ])
  })
})
