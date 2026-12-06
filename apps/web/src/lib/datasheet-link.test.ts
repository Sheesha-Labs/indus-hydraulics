import { describe, expect, it } from 'vitest'
import { productDatasheetLink } from './datasheet-link'

const doc = (over: Partial<{ kind: string; isGated: boolean }> = {}) => ({
  kind: 'datasheet',
  language: 'en',
  isGated: false,
  ...over,
})

describe('productDatasheetLink', () => {
  it('offers a download when a datasheet is attached', () => {
    expect(productDatasheetLink([doc()])).toEqual({ action: 'download', language: 'en' })
  })

  it('offers a request when nothing is attached', () => {
    expect(productDatasheetLink([])).toEqual({ action: 'request' })
  })

  it('never offers a service manual as the datasheet', () => {
    expect(productDatasheetLink([doc({ kind: 'service_manual' })]).action).toBe('request')
  })

  it('finds the datasheet even when another document comes first', () => {
    expect(productDatasheetLink([doc({ kind: 'service_manual' }), doc()]).action).toBe('download')
  })

  it('treats an on-request datasheet as a request', () => {
    expect(productDatasheetLink([doc({ isGated: true })]).action).toBe('request')
  })
})
