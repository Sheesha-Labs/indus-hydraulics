import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

/** public/sw.js (S30-T02): a notification click opens only a path on the console's own origin. */
const require = createRequire(import.meta.url)
const { safeUrl } = require('../../../public/sw.js') as {
  safeUrl: (raw: unknown, origin: string) => string
}
const ORIGIN = 'https://operations.example.test'

describe('service worker click target', () => {
  it('keeps a console path', () => {
    expect(safeUrl('/review?card=1#why', ORIGIN)).toBe('/review?card=1#why')
  })
  it('refuses another origin, a protocol-relative URL and junk', () => {
    expect(safeUrl('https://elsewhere.example/x', ORIGIN)).toBe('/today')
    expect(safeUrl('//elsewhere.example/x', ORIGIN)).toBe('/today')
    expect(safeUrl('javascript:alert(1)', ORIGIN)).toBe('/today')
    expect(safeUrl(undefined, ORIGIN)).toBe('/today')
  })
})
