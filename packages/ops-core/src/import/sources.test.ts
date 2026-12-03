import { describe, expect, it } from 'vitest'
import {
  enquiryMergeKey,
  isPersonalDomain,
  legacyEnquiryStatus,
  legacyKey,
  mapLegacyAccount,
  mapLegacyEnquiry,
  mapLegacyQuote,
  mapLegacySupplier,
} from './legacy-map'
import { decimalSlip, lookAlike, perSetVsPiece, priceFlags, priceReadings } from './price-flags'

const at = '2025-03-01T08:00:00.000Z'

describe('legacy-map', () => {
  it('an account with a company domain is Sure; personal-only contacts are not', () => {
    const a = {
      id: 'a1',
      code: 'ACC-1',
      legalName: 'Sample Client LLC',
      displayName: 'Sample Client',
      region: null,
      taxId: '000 000 000 000 000',
      createdAt: at,
      updatedAt: at,
    }
    const c = (email: string) => ({
      id: email,
      accountId: 'a1',
      email,
      firstName: 'Test',
      lastName: 'Buyer',
      phone: null,
      role: null,
      isActive: true,
    })
    const sure = mapLegacyAccount(a, [c('Buyer@SampleClient.example')], { enquiries: 3, rfqs: 1 })
    expect(sure.payload).toMatchObject({
      name: 'Sample Client',
      legalName: 'Sample Client LLC',
      type: 'client',
      domains: ['sampleclient.example'],
      trn: '000000000000000',
      volume: { enquiries: 3, rfqs: 1, threads: 0 },
    })
    expect(sure.confidence).toBe('sure')
    expect(mapLegacyAccount(a, [c('someone@gmail.com')]).confidence).toBe('likely')
    expect(isPersonalDomain('GMAIL.COM')).toBe(true)
  })

  it('a supplier: forwarder kind, contact evidence', () => {
    const s = {
      id: 's1',
      name: 'Example Valve Co',
      domain: 'examplevalve.example',
      website: null,
      country: 'it',
      kind: 'freight forwarder',
      status: null,
      createdAt: at,
      updatedAt: at,
    }
    const r = mapLegacySupplier(s, [
      {
        id: 'c',
        supplierId: 's1',
        name: 'Sales',
        role: null,
        email: 'sales@examplevalve.example',
        phone: null,
        evidenceUrl: 'https://examplevalve.example/contact',
        verifiedAt: null,
      },
    ])
    expect(r.payload).toMatchObject({
      type: 'forwarder',
      country: 'IT',
      domains: ['examplevalve.example'],
    })
    expect(r.confidence).toBe('sure')
    expect(r.evidence).toEqual(['https://examplevalve.example/contact'])
  })

  it('enquiry status, lines in order, INDUS/Q from the linked quotes', () => {
    expect(['won', 'lost', 'quoted', 'no_reply', 'open'].map(legacyEnquiryStatus)).toEqual([
      'won',
      'lost',
      'quoted',
      'no_reply',
      'open',
    ])
    const e = mapLegacyEnquiry(
      {
        id: 'e1',
        code: 'ENQ-1',
        title: 'Hoses',
        bidNo: 'PR-77',
        sourceRef: null,
        status: 'won',
        accountId: 'a1',
        createdAt: at,
      },
      [
        {
          id: 'l2',
          enquiryId: 'e1',
          position: 2,
          description: 'Gauge',
          partNumber: null,
          qty: '2',
          unit: 'EA',
        },
        {
          id: 'l1',
          enquiryId: 'e1',
          position: 1,
          description: 'Hose',
          partNumber: 'HP-1',
          qty: '10',
          unit: 'M',
        },
      ],
      ['INDUS/Q26941', 'junk']
    )
    expect(e.payload).toMatchObject({
      clientRef: 'PR-77',
      companyKey: 'public.accounts:a1',
      indusQ: ['INDUS/Q26941'],
      status: 'won',
      poSeen: true,
    })
    expect(e.payload.lines.map((l) => l.position)).toEqual([1, 2])
  })

  it('a quote needs an INDUS/Q code; a revision keeps its -R suffix', () => {
    const q = {
      id: 'q1',
      code: 'INDUS/Q26941',
      enquiryId: 'e1',
      rfqId: null,
      revision: 2,
      total: '1000.00',
      currency: 'AED',
      sentAt: at,
      acceptedAt: null,
      declinedAt: at,
      expiresAt: null,
      pdfMediaId: 'm1',
    }
    expect(mapLegacyQuote(q, [])?.payload).toMatchObject({
      number: 'INDUS/Q26941-R2',
      revision: 2,
      status: 'lost',
      enquiryKey: 'public.enquiries:e1',
      pdfMediaId: 'm1',
    })
    expect(mapLegacyQuote({ ...q, code: 'OLD-7' }, [])).toBeNull()
    expect(legacyKey('quotes', 'q1')).toBe('public.quotes:q1')
  })

  it('one enquiry seen in three places merges on the INDUS/Q base, else the client ref, else the thread', () => {
    expect(enquiryMergeKey({ indusQ: 'INDUS/Q26941-R2', clientRef: 'PR-1', threadId: 't' })).toBe(
      'q:26941'
    )
    expect(enquiryMergeKey({ indusQ: 'indus/q26941' })).toBe('q:26941')
    expect(enquiryMergeKey({ clientRef: ' PR  1 ' })).toBe('ref:pr 1')
    expect(enquiryMergeKey({ threadId: 't1' })).toBe('thread:t1')
    expect(enquiryMergeKey({})).toBeNull()
  })
})

describe('price-flags', () => {
  it.each([
    ['EUR 1.240,00', [{ value: '1240.00', reading: 'decimal comma' }]],
    ['1,240.00', [{ value: '1240.00', reading: 'as printed' }]],
    ['124,00', [{ value: '124.00', reading: 'decimal comma' }]],
    [
      '1.240',
      [
        { value: '1.240', reading: 'as printed' },
        { value: '1240', reading: 'dot as thousands' },
      ],
    ],
    ['1.240.500', [{ value: '1240500', reading: 'dot as thousands' }]],
    ['0.125', [{ value: '0.125', reading: 'as printed' }]],
    ['USD 99', [{ value: '99', reading: 'as printed' }]],
  ] as const)('%s', (printed, readings) => {
    expect(priceReadings(printed)).toEqual(readings)
  })

  it('a 10× outlier against its peers', () => {
    expect(decimalSlip(1240, [120, 124, 130])).toBe('high')
    expect(decimalSlip(12.4, [120, 124, 130])).toBe('low')
    expect(decimalSlip(140, [120, 124, 130])).toBeNull()
    expect(decimalSlip(1240, [124])).toBeNull()
  })

  it('look-alike part numbers and set vs piece', () => {
    expect(lookAlike('6316-C3', '6316 C3')).toBe(true)
    expect(lookAlike('6316-C3', '6316-c3')).toBe(false)
    expect(lookAlike('6316', '6317')).toBe(false)
    expect(perSetVsPiece({ uom: 'SET' }, ['pcs', 'ea'])).toBe(true)
    expect(perSetVsPiece({ uom: 'pcs', description: 'Seal kit' }, ['pcs', 'pcs'])).toBe(true)
    expect(perSetVsPiece({ uom: 'pcs' }, ['pcs'])).toBe(false)
  })

  it('collects every flag a price carries', () => {
    expect(
      priceFlags({
        printed: '1.240',
        unit: 1240,
        peers: [120, 124],
        partNumber: '6316-C3',
        otherPartNumbers: ['6316 C3'],
        uom: 'SET',
        peerUoms: ['pcs', 'pcs'],
      })
    ).toMatchObject({
      ask: ['decimal', 'same_part', 'per_set'],
      slip: 'high',
      lookAlikeOf: '6316 C3',
    })
    expect(priceFlags({ printed: '124.00', unit: 124, peers: [120, 130] }).ask).toEqual([])
  })
})
