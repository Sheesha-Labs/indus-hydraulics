import { describe, expect, it } from 'vitest'
import { productDatasheetLink } from './datasheet-link'

const product = { sku: 'IH-AD-JIC-001', title: 'JIC male adapter', url: 'https://x.test/p/jic' }
const doc = (over: Partial<{ id: string; kind: string; isGated: boolean }> = {}) => ({
  id: 'd1',
  kind: 'datasheet',
  title: 'JIC male adapter datasheet',
  language: 'en',
  isGated: false,
  ...over,
})

describe('productDatasheetLink', () => {
  it('downloads an attached datasheet through the documents route', () => {
    const link = productDatasheetLink(product, [doc()])
    expect(link).toMatchObject({ action: 'download', href: '/api/documents/d1' })
  })

  it('offers a request when nothing is attached', () => {
    const link = productDatasheetLink(product, [])
    expect(link.action).toBe('request')
    expect(link.href.startsWith('mailto:')).toBe(true)
    expect(decodeURIComponent(link.href)).toContain(
      'Datasheet request: JIC male adapter (IH-AD-JIC-001)'
    )
  })

  it('never offers a service manual as the datasheet', () => {
    const link = productDatasheetLink(product, [doc({ id: 'm1', kind: 'service_manual' })])
    expect(link.action).toBe('request')
  })

  it('picks the datasheet even when another document comes first', () => {
    const link = productDatasheetLink(product, [
      doc({ id: 'm1', kind: 'service_manual' }),
      doc({ id: 'd2' }),
    ])
    expect(link).toMatchObject({ action: 'download', href: '/api/documents/d2' })
  })

  it('turns an on-request datasheet into a request, not a dead download', () => {
    const link = productDatasheetLink(product, [doc({ isGated: true })])
    expect(link.action).toBe('request')
  })
})
