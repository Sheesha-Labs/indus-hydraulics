import { describe, expect, it } from 'vitest'
import { countryCode, directoryCompanies, directoryHeader } from './directory-rows'

const HEADER = [
  'name',
  'type',
  'domain',
  'website',
  'country',
  'city',
  'phone',
  'contact_name',
  'contact_email',
  'contact_phone',
  'contact_role',
  'categories',
  'refs',
  'first_contacted',
  'last_contacted',
  'replied',
  'notes',
]
const at = directoryHeader(HEADER)!
const row = (o: Partial<Record<string, string>>) => HEADER.map((h) => o[h] ?? '')

describe('directoryHeader', () => {
  it('needs name, type and a domain or contact email; ignores case, spaces and underscores', () => {
    expect(directoryHeader(['Name', 'Type', 'Contact Email'])).toMatchObject({
      name: 0,
      type: 1,
      contact_email: 2,
    })
    expect(directoryHeader(['name', 'type'])).toBeNull()
    expect(directoryHeader(['Supplier', 'Email', 'Status'])).toBeNull()
  })
})

describe('directoryCompanies', () => {
  it('groups contacts by domain, merges refs, categories and dates; a person-kept list with a matching contact is Sure', () => {
    const out = directoryCompanies(
      [
        row({
          name: 'Example Valve Co',
          type: 'supplier',
          domain: 'www.example-valve.test',
          country: 'United Arab Emirates',
          contact_name: 'A Buyer',
          contact_email: 'a@example-valve.test',
          categories: 'valves',
          refs: 'IH-RFQ-2611-P26',
          first_contacted: '2026-11-16',
          last_contacted: '2026-11-20',
          replied: 'N',
        }),
        row({
          name: 'Example Valve Co LLC',
          type: 'supplier',
          domain: 'example-valve.test',
          contact_email: 'b@example-valve.test',
          categories: 'valves; fittings',
          refs: 'IH-RFQ-2612-P05',
          first_contacted: '2026-12-01',
          last_contacted: '2026-12-02',
          replied: 'Y',
        }),
      ],
      at
    )
    expect(out).toHaveLength(1)
    const c = out[0]!
    expect(c.key).toBe('domain:example-valve.test')
    expect(c.confidence).toBe('sure')
    expect(c.payload).toMatchObject({
      name: 'Example Valve Co',
      type: 'supplier',
      country: 'AE',
      categories: ['valves', 'fittings'],
      refs: ['IH-RFQ-2611-P26', 'IH-RFQ-2612-P05'],
      seen: { first: '2026-11-16', last: '2026-12-02' },
      replied: true,
    })
    expect(c.payload.contacts.map((x) => x.email)).toEqual([
      'a@example-valve.test',
      'b@example-valve.test',
    ])
  })

  it('a personal mailbox never becomes the domain: keyed by name and only Likely', () => {
    const [c] = directoryCompanies(
      [
        row({
          name: 'Sample Traders',
          type: 'supplier',
          contact_email: 'sample.traders@gmail.com',
        }),
      ],
      at
    )
    expect(c!.key).toBe('name:sample traders')
    expect(c!.payload.domains).toEqual([])
    expect(c!.confidence).toBe('likely')
    expect(c!.ask).toContain('no_domain')
  })

  it('principal wins over a supplier listing of the same company; an unknown type asks', () => {
    const [p] = directoryCompanies(
      [
        row({
          name: 'Example Maker',
          type: 'principal',
          domain: 'maker.test',
          contact_email: 'x@maker.test',
        }),
        row({
          name: 'Example Maker',
          type: 'supplier',
          domain: 'maker.test',
          contact_email: 'y@maker.test',
        }),
      ],
      at
    )
    expect(p!.payload.type).toBe('principal')
    expect(p!.confidence).toBe('sure')
    const [u] = directoryCompanies(
      [
        row({
          name: 'Mystery Co',
          type: 'partner',
          domain: 'mystery.test',
          contact_email: 'z@mystery.test',
        }),
      ],
      at
    )
    expect(u!.payload.type).toBe('supplier')
    expect(u!.ask).toContain('type')
    expect(u!.confidence).toBe('likely')
  })
})

describe('countryCode', () => {
  it('keeps ISO-2, maps common names, nulls the rest', () => {
    expect(
      ['ae', 'UAE', 'Saudi Arabia', 'India', 'China', 'United Kingdom', 'Atlantis', ''].map(
        countryCode
      )
    ).toEqual(['AE', 'AE', 'SA', 'IN', 'CN', 'GB', null, null])
  })
})
