import { expect, test } from '../signed-in'

/**
 * S37-T01 · security headers on real responses (checked, not assumed): a signed-in console page, the sign-in page,
 * a protected API without a session and a client link. Values from src/lib/security-headers.ts.
 */
const COMMON = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'x-robots-tag': 'noindex, nofollow, noarchive, nosnippet',
}

function expectCommon(h: Record<string, string>) {
  for (const [k, v] of Object.entries(COMMON)) expect(h[k], k).toBe(v)
  const csp = h['content-security-policy'] ?? ''
  expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]{24}' 'strict-dynamic'/)
  expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/)
  expect(csp).toContain("frame-ancestors 'none'")
}

test('@security console HTML: headers, nonce per request, never cached', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  const a = await page.goto('/today')
  const ha = await a!.allHeaders()
  expectCommon(ha)
  expect(ha['referrer-policy']).toBe('strict-origin-when-cross-origin')
  // next dev sends "no-cache, must-revalidate"; a production build sends "private, no-cache, no-store, max-age=0,
  // must-revalidate" for every dynamic page (checked on production in the S37 review). Never public, never cached.
  expect(ha['cache-control']).toMatch(/no-store|no-cache/)
  expect(ha['cache-control']).not.toMatch(/public|s-maxage/)
  const b = await page.goto('/today')
  const nonce = (h: Record<string, string>) =>
    /'nonce-([^']+)'/.exec(h['content-security-policy']!)![1]
  expect(nonce(await b!.allHeaders())).not.toBe(nonce(ha))
})

test('@security sign-in, a protected API and a client link', async ({ request }) => {
  const signIn = await request.get('/sign-in')
  expectCommon(signIn.headers())

  const api = await request.get('/api/health', { maxRedirects: 0 })
  expect([401, 403, 307]).toContain(api.status())
  expectCommon(api.headers())

  const client = await request.get('/q/not-a-token', { maxRedirects: 0 })
  expect(client.status()).toBe(404)
  const h = client.headers()
  expectCommon(h)
  expect(h['referrer-policy']).toBe('no-referrer')
  expect(h['cache-control']).toMatch(/no-store|no-cache/)
  expect(h['cache-control']).not.toMatch(/public|s-maxage/)
  expect(h['content-security-policy']).toContain("form-action 'self';")
})
