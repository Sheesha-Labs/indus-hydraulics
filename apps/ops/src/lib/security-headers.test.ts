import { describe, expect, it } from 'vitest'
import {
  buildCsp,
  buildHeaders,
  cspReportUrl,
  newNonce,
  sentryTunnelAllowed,
} from './security-headers'

const ENV = {
  supabaseUrl: 'https://abcd.supabase.co',
  sentryDsn: 'https://key@o123.ingest.sentry.io/456',
}

describe('buildHeaders', () => {
  it('sets the headers every response carries', () => {
    for (const kind of ['console', 'client'] as const) {
      const h = buildHeaders({ nonce: 'n1', kind, env: ENV })
      expect(h['X-Robots-Tag']).toBe('noindex, nofollow, noarchive, nosnippet')
      expect(h['X-Frame-Options']).toBe('DENY')
      expect(h['X-Content-Type-Options']).toBe('nosniff')
      expect(h['Strict-Transport-Security']).toBe('max-age=63072000; includeSubDomains; preload')
      expect(h['Permissions-Policy']).toBe('camera=(), microphone=(), geolocation=()')
      expect(h['Content-Security-Policy']).toContain("'nonce-n1'")
    }
  })

  it('console pages: Supabase in connect-src, no Sentry host (tunnel), normal referrer, cacheable by Next', () => {
    const h = buildHeaders({ nonce: 'n1', kind: 'console', env: ENV })
    const csp = h['Content-Security-Policy']!
    expect(csp).toContain("connect-src 'self' https://abcd.supabase.co;")
    expect(csp).not.toMatch(/connect-src[^;]*sentry/)
    expect(csp).toContain("script-src 'self' 'nonce-n1' 'strict-dynamic'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("form-action 'self' https://accounts.google.com")
    expect(csp).not.toContain('unsafe-eval')
    expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
    expect(h['Cache-Control']).toBeUndefined()
  })

  it('client pages: Supabase only for signed uploads (S18), no referrer, never cached', () => {
    const h = buildHeaders({ nonce: 'n2', kind: 'client', env: ENV })
    // A PO or payment advice up to 20 MB goes straight to a signed single-object upload URL (Vercel caps a
    // function body at 4.5 MB); images and scripts still come from the app's own origin only.
    expect(h['Content-Security-Policy']).toContain("connect-src 'self' https://abcd.supabase.co;")
    expect(h['Content-Security-Policy']).toContain("frame-ancestors 'none'")
    expect(h['Content-Security-Policy']).toContain("form-action 'self';")
    expect(h['Referrer-Policy']).toBe('no-referrer')
    expect(h['Cache-Control']).toBe('private, no-store')
  })

  it('allows eval only in development, and drops upgrade-insecure-requests there', () => {
    expect(buildCsp('n', 'console', { dev: true })).toContain("'unsafe-eval'")
    expect(buildCsp('n', 'console', { dev: true })).not.toContain('upgrade-insecure-requests')
    expect(buildCsp('n', 'console', {})).toContain('upgrade-insecure-requests')
  })

  it('ignores malformed Supabase and Sentry values rather than emitting them', () => {
    const csp = buildCsp('n', 'console', { supabaseUrl: 'not a url', sentryDsn: '::' })
    expect(csp).toContain("connect-src 'self';")
  })

  it('script-src never allows inline or eval outside development, on any surface', () => {
    for (const kind of ['console', 'client'] as const) {
      const script = buildCsp('n', kind, ENV)
        .split('; ')
        .find((d) => d.startsWith('script-src'))!
      expect(script).not.toContain('unsafe-inline')
      expect(script).not.toContain('unsafe-eval')
      expect(buildCsp('n', kind, ENV)).toContain("object-src 'none'")
      expect(buildCsp('n', kind, ENV)).toContain("base-uri 'none'")
    }
  })

  it('violations report to Sentry security endpoint through report-to', () => {
    const h = buildHeaders({ nonce: 'n', kind: 'console', env: ENV })
    expect(h['Content-Security-Policy']).toMatch(/; report-to csp$/)
    expect(h['Reporting-Endpoints']).toBe(
      'csp="https://o123.ingest.sentry.io/api/456/security/?sentry_key=key"'
    )
    expect(cspReportUrl(undefined)).toBeNull()
    expect(cspReportUrl('https://o1.ingest.sentry.io/notanumber')).toBeNull()
    expect(buildHeaders({ nonce: 'n', kind: 'console' })['Reporting-Endpoints']).toBeUndefined()
  })
})

describe('newNonce', () => {
  it('is 128 random bits in base64, different per call', () => {
    const seen = new Set(Array.from({ length: 200 }, () => newNonce()))
    expect(seen.size).toBe(200)
    for (const n of seen) {
      expect(n).toMatch(/^[A-Za-z0-9+/]{22}==$/)
      expect(atob(n).length).toBe(16)
    }
  })
})

describe('sentryTunnelAllowed', () => {
  const q = (s: string) => new URLSearchParams(s)
  it('relays only to the DSN org, project and region', () => {
    expect(sentryTunnelAllowed(q('o=123&p=456'), ENV.sentryDsn)).toBe(true)
    expect(sentryTunnelAllowed(q('o=999&p=456'), ENV.sentryDsn)).toBe(false)
    expect(sentryTunnelAllowed(q('o=123&p=1'), ENV.sentryDsn)).toBe(false)
    expect(sentryTunnelAllowed(q('o=123&p=456&r=us'), ENV.sentryDsn)).toBe(false)
    expect(sentryTunnelAllowed(q('o=123&p=456'), undefined)).toBe(false)
    const de = 'https://k@o7.ingest.de.sentry.io/8'
    expect(sentryTunnelAllowed(q('o=7&p=8&r=de'), de)).toBe(true)
    expect(sentryTunnelAllowed(q('o=7&p=8'), de)).toBe(false)
  })
})
