import { describe, expect, it } from 'vitest'
import { compareCandidates, priorityFor, type PriorityInput } from './candidate-priority'
import { matchDirectory, phoneKey, trigramSimilarity } from './dedupe'
import { extractPhones } from './phone-extraction'
import { riskFlags, type RiskInput } from './risk-flags'
import type { FoundContact } from './research'

/** S13-T01: the board 124 examples, with invented .example suppliers. */
const verifiedEmail: FoundContact = {
  kind: 'email',
  value: 'sales@downhole.example',
  verification: 'on_page',
  sourceUrl: 'https://downhole.example/contact',
  fetchedAt: '2026-11-13T10:14:00Z',
}
const directoryPhone: FoundContact = {
  kind: 'phone',
  value: '+971 2 555 7712',
  verification: 'directory_only',
  sourceUrl: null,
  fetchedAt: null,
}

const base: PriorityInput = {
  type: 'stockist',
  exactPart: true,
  authorised: false,
  localStock: true,
  ownWebsite: true,
  contacts: [verifiedEmail],
  flags: [],
}

describe('priorityFor', () => {
  it('A: exact part, local stock, verified contact', () => {
    expect(priorityFor(base).priority).toBe('a')
  })

  it('A: an authorised distributor with the range on its site', () => {
    expect(
      priorityFor({ ...base, type: 'distributor', localStock: false, authorised: true }).priority
    ).toBe('a')
  })

  it('B: lists "all sizes" but no part numbers', () => {
    const r = priorityFor({ ...base, type: 'trader', exactPart: false, localStock: false })
    expect(r).toEqual({ priority: 'b', reasons: ['no proof of the exact part'] })
  })

  it('B: one low flag (OEM claim not on the locator)', () => {
    const r = priorityFor({
      ...base,
      flags: [{ kind: 'oem_claim_unverified', evidenceUrl: 'https://downhole.example/about' }],
    })
    expect(r.priority).toBe('b')
  })

  it('C: a high flag, a marketplace store, or no verified contact', () => {
    expect(
      priorityFor({
        ...base,
        flags: [{ kind: 'certificate_mismatch', evidenceUrl: 'https://downhole.example/iso' }],
      }).priority
    ).toBe('c')
    expect(priorityFor({ ...base, ownWebsite: false }).priority).toBe('c')
    const none = priorityFor({ ...base, contacts: [directoryPhone] })
    expect(none).toEqual({ priority: 'c', reasons: ['no verified contact'] })
  })

  it('orders A before B before C, then by evidence', () => {
    const list = [
      { priority: 'c' as const, evidenceCount: 3, name: 'C one' },
      { priority: 'a' as const, evidenceCount: 1, name: 'A thin' },
      { priority: 'a' as const, evidenceCount: 2, name: 'A strong' },
      { priority: null, evidenceCount: 0, name: 'Unrated' },
      { priority: 'b' as const, evidenceCount: 1, name: 'B one' },
    ]
    expect(list.sort(compareCandidates).map((x) => x.name)).toEqual([
      'A strong',
      'A thin',
      'B one',
      'C one',
      'Unrated',
    ])
  })
})

describe('riskFlags', () => {
  const none: RiskInput = {
    website: 'https://hengli.example',
    marketplaceUrls: [],
    brandsSold: [],
    authorisedBrands: [],
    greyMarketBrands: [],
    certificates: [],
    oemClaim: null,
    oemLocatorConfirmed: false,
    modelSignals: [],
  }

  it('flags a certificate issued to another domain', () => {
    const f = riskFlags({
      ...none,
      certificates: [{ url: 'https://hengli.example/iso', issuedToDomain: 'other-maker.example' }],
    })
    expect(f.map((x) => x.kind)).toEqual(['certificate_mismatch'])
  })

  it('a certificate for its own domain is fine', () => {
    expect(
      riskFlags({
        ...none,
        certificates: [{ url: 'https://hengli.example/iso', issuedToDomain: 'www.hengli.example' }],
      })
    ).toEqual([])
  })

  it('marketplace only, grey market and an unconfirmed OEM claim', () => {
    const f = riskFlags({
      ...none,
      website: null,
      marketplaceUrls: ['https://market.example/store/42'],
      brandsSold: [{ brand: 'Brandco', url: 'https://market.example/store/42/brandco' }],
      greyMarketBrands: ['BrandCo'],
      oemClaim: { url: 'https://market.example/store/42/about', quote: 'Authorised partner' },
    })
    expect(f.map((x) => x.kind)).toEqual([
      'marketplace_only',
      'grey_market',
      'oem_claim_unverified',
    ])
  })

  it('a model-judged flag needs a URL and a quote', () => {
    const f = riskFlags({
      ...none,
      modelSignals: [
        { kind: 'copied_spec', url: null, quote: 'same drawing' },
        { kind: 'copied_spec', url: 'https://hengli.example/spec.pdf', quote: '' },
        { kind: 'made_up', url: 'https://hengli.example/x', quote: 'x' },
      ],
    })
    expect(f).toEqual([])
    const g = riskFlags({
      ...none,
      modelSignals: [
        { kind: 'copied_spec', url: 'https://hengli.example/spec.pdf', quote: 'same drawing' },
      ],
    })
    expect(g.map((x) => x.kind)).toEqual(['copied_spec'])
  })
})

describe('matchDirectory', () => {
  const known = [
    {
      companyId: 'k1',
      name: 'Arkan Oilfield Trading LLC',
      website: 'https://arkanoilfield.example',
      country: 'AE',
      phones: ['+971 2 555 7712'],
    },
    { companyId: 'k2', name: 'Al Manara Electricals', website: null, country: 'AE', phones: [] },
  ]

  it('by registrable domain, phone and close name', () => {
    expect(
      matchDirectory(
        { name: 'Other', website: 'http://www.arkanoilfield.example/p', country: 'AE', phones: [] },
        known
      )
    ).toEqual({ companyId: 'k1', reason: 'domain' })
    expect(
      matchDirectory(
        { name: 'Arkan OFS', website: null, country: 'AE', phones: ['00971 2 5557712'] },
        known
      )
    ).toEqual({ companyId: 'k1', reason: 'phone' })
    expect(
      matchDirectory(
        { name: 'Al Manara Electricals LLC', website: null, country: 'AE', phones: [] },
        known
      )
    ).toEqual({ companyId: 'k2', reason: 'name' })
  })

  it('a close name in another country is not a match', () => {
    expect(
      matchDirectory(
        { name: 'Al Manara Electricals', website: null, country: 'SA', phones: [] },
        known
      )
    ).toBeNull()
  })

  it('phone keys and name similarity', () => {
    expect(phoneKey('+971 4 880 2140')).toBe('97148802140')
    expect(phoneKey('00971 4 880 2140')).toBe('97148802140')
    expect(phoneKey('123')).toBeNull()
    expect(trigramSimilarity('Gulf Downhole Supplies FZE', 'Gulf Downhole Supplies')).toBe(1)
  })
})

describe('extractPhones', () => {
  it('returns numbers as written, from tel: links and the text', () => {
    const html = `<a href="tel:+97148802140">Call</a><p>Export desk: +966 13 812 5530</p>
      <script>var x = "+1 555 000 0000 0000"</script><p>Order 2026-11-13</p>`
    expect(
      extractPhones({ html, pageUrl: 'https://x.example/contact' }).map((p) => p.phone)
    ).toEqual(['+97148802140', '+966 13 812 5530'])
  })
})
