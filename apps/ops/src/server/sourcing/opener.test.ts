import { describe, expect, it } from 'vitest'
import { fetchSupplierPage, isPrivateAddress, pageText, supplierHost } from './opener'

/** S12-T04: the opener fetches one page of the supplier's own site and nothing else. */
describe('supplier page fetch', () => {
  it('refuses private, loopback and link-local addresses', () => {
    expect(
      [
        '10.0.0.1',
        '127.0.0.1',
        '169.254.1.1',
        '172.20.0.1',
        '192.168.1.1',
        '100.64.0.1',
        '0.0.0.0',
        '::1',
        'fd00::1',
        'fe80::1',
      ].every(isPrivateAddress)
    ).toBe(true)
    expect(isPrivateAddress('93.184.216.34')).toBe(false)
    expect(isPrivateAddress('2606:2800:220:1::1')).toBe(false)
  })

  it('reads the host from the website or the first domain', () => {
    expect(supplierHost('https://www.example-bearing.example/products', [])).toBe(
      'www.example-bearing.example'
    )
    expect(supplierHost(null, ['example-bearing.example'])).toBe('example-bearing.example')
    expect(supplierHost(null, [])).toBeNull()
    expect(supplierHost('::bad::', [])).toBeNull()
  })

  it('strips scripts and tags from the page', () => {
    expect(pageText('<p>Deep&nbsp;groove <b>ball</b> bearings</p><script>x()</script>')).toBe(
      'Deep groove ball bearings'
    )
  })

  const html = (body: string) =>
    new Response(`<html><body>${body}</body></html>`, {
      status: 200,
      headers: { 'content-type': 'text/html' },
    })
  const page =
    'We stock 6316-C3 and 22220 series bearings with EN 10204 3.1 certificates on request.'

  it('fetches https only, follows a redirect within the same domain, refuses one that leaves it', async () => {
    const resolve = async () => ['93.184.216.34']
    const ok = await fetchSupplierPage('example-bearing.example', {
      resolve,
      fetch: (async (url: string) =>
        url.endsWith('.example/')
          ? new Response(null, { status: 301, headers: { location: '/products' } })
          : html(page)) as unknown as typeof fetch,
    })
    expect(ok).toEqual({ url: 'https://example-bearing.example/products', text: page })
    const away = await fetchSupplierPage('example-bearing.example', {
      resolve,
      fetch: (async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://elsewhere.example/' },
        })) as unknown as typeof fetch,
    })
    expect(away).toBeNull()
  })

  it('never fetches a host that resolves to a private address', async () => {
    let called = false
    const out = await fetchSupplierPage('intranet.example', {
      resolve: async () => ['10.1.2.3'],
      fetch: (async () => {
        called = true
        return html(page)
      }) as unknown as typeof fetch,
    })
    expect(out).toBeNull()
    expect(called).toBe(false)
  })

  it('refuses non-HTML and failed responses', async () => {
    const resolve = async () => ['93.184.216.34']
    expect(
      await fetchSupplierPage('example-bearing.example', {
        resolve,
        fetch: (async () =>
          new Response('{}', {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })) as unknown as typeof fetch,
      })
    ).toBeNull()
    expect(
      await fetchSupplierPage('example-bearing.example', {
        resolve,
        fetch: (async () => new Response('x', { status: 500 })) as unknown as typeof fetch,
      })
    ).toBeNull()
  })
})
