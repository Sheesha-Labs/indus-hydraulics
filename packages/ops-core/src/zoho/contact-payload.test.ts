import { describe, expect, it } from 'vitest'
import { normaliseCompanyName } from '../directory/names'
import {
  buildContactPayload,
  matchZohoContact,
  taxTreatmentFor,
  type CompanyForZoho,
} from './contact-payload'

const company: CompanyForZoho = {
  name: 'Sample Client LLC',
  domains: ['sampleclient.example'],
  trn: '000 000 000 000 000',
  country: 'AE',
  kind: 'customer',
  contacts: [{ firstName: 'Test', lastName: 'Buyer', email: 'buyer@sampleclient.example' }],
}

describe('matchZohoContact', () => {
  const contacts = [
    { contact_id: 'a', contact_name: 'Other Co', email: 'x@other.example' },
    {
      contact_id: 'b',
      contact_name: 'Sample Client',
      contact_persons: [{ email: 'p@sampleclient.example' }],
    },
    { contact_id: 'c', contact_name: 'Unrelated', tax_reg_no: '000000000000000' },
  ]
  it('domain first, then TRN, then name', () => {
    expect(matchZohoContact(company, contacts)).toEqual({ kind: 'domain', zohoId: 'b' })
    expect(matchZohoContact({ ...company, domains: [] }, contacts)).toEqual({
      kind: 'trn',
      zohoId: 'c',
    })
    expect(matchZohoContact({ ...company, domains: [], trn: null }, contacts)).toEqual({
      kind: 'name',
      zohoId: 'b',
    })
  })
  it('two at the same level is ambiguous; none is null', () => {
    const two = [
      ...contacts,
      {
        contact_id: 'd',
        contact_name: 'Sample Client L.L.C.',
        website: 'www.sampleclient.example',
      },
    ]
    expect(matchZohoContact(company, two)).toEqual({
      kind: 'ambiguous',
      level: 'domain',
      zohoIds: ['b', 'd'],
    })
    expect(
      matchZohoContact(
        { ...company, domains: ['nowhere.example'], trn: null, name: 'Nobody' },
        contacts
      )
    ).toBeNull()
  })
  it('normalises legal suffixes and punctuation', () => {
    expect(normaliseCompanyName('Sample Client L.L.C.')).toBe(
      normaliseCompanyName('SAMPLE CLIENT LLC')
    )
  })
})

describe('buildContactPayload', () => {
  it('builds a customer with TRN and tax treatment', () => {
    const r = buildContactPayload(company)
    expect(r.ok && r.payload).toMatchObject({
      contact_name: 'Sample Client LLC',
      contact_type: 'customer',
      tax_treatment: 'vat_registered',
      tax_reg_no: '000000000000000',
      website: 'https://sampleclient.example',
    })
  })
  it('never carries bank details', () => {
    expect(buildContactPayload({ ...company, iban: 'TEST' } as CompanyForZoho)).toEqual({
      ok: false,
      error: 'Bank details are never sent to Zoho.',
    })
  })
  it('tax treatment by country', () => {
    expect(taxTreatmentFor('AE', null)).toBe('vat_not_registered')
    expect(taxTreatmentFor('SA', '000000000000000')).toBe('gcc_vat_registered')
    expect(taxTreatmentFor('DE', null)).toBe('non_gcc')
  })
})
