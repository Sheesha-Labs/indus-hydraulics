import { describe, expect, it } from 'vitest'
import {
  decideWebsiteClient,
  matchableDomain,
  websiteCompanyName,
  websiteMatchLabel,
} from './match'

const row = (
  companyId: string,
  basis: 'contact_email' | 'contact_phone' | 'domain',
  contactId: string | null = null
) => ({
  companyId,
  companyName: companyId === 'a' ? 'Sample Client LLC' : 'Example Trading',
  contactId,
  basis,
})

describe('decideWebsiteClient', () => {
  it('no rows: a new client', () => {
    expect(decideWebsiteClient([])).toEqual({ kind: 'new' })
  })

  it('one company: matched, with the contact the email named', () => {
    expect(decideWebsiteClient([row('a', 'domain'), row('a', 'contact_email', 'c1')])).toEqual({
      kind: 'matched',
      companyId: 'a',
      companyName: 'Sample Client LLC',
      contactId: 'c1',
      basis: ['contact_email', 'domain'],
    })
  })

  it('a phone match names the contact when no email does', () => {
    const m = decideWebsiteClient([row('a', 'contact_phone', 'c2')])
    expect(m).toMatchObject({ kind: 'matched', contactId: 'c2', basis: ['contact_phone'] })
  })

  it('two companies: the contact email decides', () => {
    expect(
      decideWebsiteClient([row('a', 'domain'), row('b', 'contact_email', 'c3')])
    ).toMatchObject({
      kind: 'matched',
      companyId: 'b',
    })
  })

  it('two companies by email: unsure, nothing guessed', () => {
    expect(
      decideWebsiteClient([row('a', 'contact_email', 'c1'), row('b', 'contact_email', 'c3')])
    ).toEqual({
      kind: 'unsure',
      candidates: [
        { companyId: 'b', companyName: 'Example Trading' },
        { companyId: 'a', companyName: 'Sample Client LLC' },
      ],
    })
  })

  it('two companies by domain only: unsure', () => {
    expect(decideWebsiteClient([row('a', 'domain'), row('b', 'domain')]).kind).toBe('unsure')
  })
})

describe('helpers', () => {
  it('never matches a public webmail domain', () => {
    expect(matchableDomain('someone@gmail.com')).toBeNull()
    expect(matchableDomain('someone@example.com')).toBe('example.com')
  })

  it('names a company from what the visitor gave', () => {
    expect(
      websiteCompanyName({ company: ' Sample Client LLC ', email: 'a@x.com', name: 'A' })
    ).toBe('Sample Client LLC')
    expect(websiteCompanyName({ company: '', email: 'a@example.com', name: 'A B' })).toBe(
      'example.com'
    )
    expect(websiteCompanyName({ company: null, email: 'a@gmail.com', name: 'A B' })).toBe('A B')
  })

  it('labels the match', () => {
    expect(websiteMatchLabel({ kind: 'new' })).toBe('New client')
    expect(
      websiteMatchLabel({
        kind: 'matched',
        companyId: 'a',
        companyName: 'x',
        contactId: null,
        basis: ['domain'],
      })
    ).toBe('Known domain')
  })
})
