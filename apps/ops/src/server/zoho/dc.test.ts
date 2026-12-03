import { describe, expect, it } from 'vitest'
import { apiDomainFrom, dcFromCallback, zohoApiBase } from './dc'

describe('Zoho data centre detection', () => {
  it('reads the UAE and US callbacks', () => {
    expect(dcFromCallback({ location: 'ae', accountsServer: 'https://accounts.zoho.ae' })).toEqual({
      dataCentre: 'ae',
      accountsServer: 'https://accounts.zoho.ae',
    })
    expect(
      dcFromCallback({ location: 'us', accountsServer: 'https://accounts.zoho.com/' })
    ).toEqual({
      dataCentre: 'us',
      accountsServer: 'https://accounts.zoho.com',
    })
    expect(dcFromCallback({ accountsServer: 'https://accounts.zoho.com.au' })?.dataCentre).toBe(
      'com.au'
    )
  })

  it('refuses any host that is not a Zoho accounts host', () => {
    for (const host of [
      'https://evil.example',
      'http://accounts.zoho.com',
      'https://accounts.zoho.com.evil.example',
      '',
    ])
      expect(dcFromCallback({ location: 'us', accountsServer: host })).toBeNull()
  })

  it('takes the API domain from the token response only when it is a Zoho API host', () => {
    expect(apiDomainFrom('https://www.zohoapis.ae')).toBe('https://www.zohoapis.ae')
    expect(apiDomainFrom('https://www.zohoapis.com/')).toBe('https://www.zohoapis.com')
    expect(apiDomainFrom('https://www.zohoapis.evil.example')).toBeNull()
    expect(apiDomainFrom(undefined)).toBeNull()
    expect(zohoApiBase({ apiDomain: 'https://www.zohoapis.ae' })).toBe(
      'https://www.zohoapis.ae/books/v3'
    )
    expect(() => zohoApiBase({ apiDomain: null })).toThrow()
  })
})
