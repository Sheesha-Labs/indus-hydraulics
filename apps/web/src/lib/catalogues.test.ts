import { afterEach, describe, expect, it } from 'vitest'
import { catalogueDownloadPath, catalogueFileUrl, trackedParams } from './catalogues'

afterEach(() => {
  delete process.env.CATALOGUE_FILES_BASE_URL
})

describe('catalogueFileUrl', () => {
  it('is null until a base URL is configured', () => {
    expect(catalogueFileUrl({ fileName: 'a.pdf' })).toBeNull()
  })

  it('joins the base and the encoded file name, tolerating a trailing slash', () => {
    process.env.CATALOGUE_FILES_BASE_URL = 'https://files.example.com/catalogues/'
    expect(catalogueFileUrl({ fileName: 'a b.pdf' })).toBe(
      'https://files.example.com/catalogues/a%20b.pdf'
    )
  })
})

describe('trackedParams', () => {
  it('keeps the campaign tags and drops blanks', () => {
    const p = trackedParams(new URLSearchParams('ref=AF-012&utm_source=email&utm_campaign=&x=1'))
    expect(p).toEqual({
      ref: 'AF-012',
      utmSource: 'email',
      utmMedium: null,
      utmCampaign: null,
      utmContent: null,
    })
  })

  it('caps a long value', () => {
    const p = trackedParams(new URLSearchParams(`ref=${'x'.repeat(500)}`))
    expect(p.ref).toHaveLength(120)
  })
})

describe('catalogueDownloadPath', () => {
  it('points at the tracked route', () => {
    expect(catalogueDownloadPath('hose')).toBe('/catalogues/hose/download')
  })
})
