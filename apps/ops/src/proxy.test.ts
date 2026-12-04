import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { encode } from 'next-auth/jwt'

/**
 * The proxy with a real Ops session token (S03-T02): a live session passes, a revoked sid is sent to
 * /sign-in?reason=session_revoked with its cookie cleared once the 60 s cache refreshes, and the
 * revocation query runs at most once per TTL however many requests arrive.
 */
const h = vi.hoisted(() => ({ revoked: [] as string[], queries: 0 }))

vi.mock('@indus/ops-db', () => ({
  opsDb: {
    userSession: {
      findMany: async () => {
        h.queries += 1
        return h.revoked.map((id) => ({ id }))
      },
    },
  },
}))
vi.mock('./lib/env', () => ({ env: () => ({ APP_ENV: 'test' }) }))

const SECRET = 'proxy-test-secret-0123456789abcdef0123456789'
const COOKIE = 'indus.ops-session'
const SID = '01937a5e-0000-7000-8000-000000000001'

async function sessionCookie(claims: Record<string, unknown>): Promise<string> {
  return encode({ token: claims, secret: SECRET, salt: COOKIE, maxAge: 8 * 3600 })
}

function get(path: string, cookie?: string): NextRequest {
  return new NextRequest(new URL(path, 'http://localhost:3132'), {
    headers: cookie ? { cookie: `${COOKIE}=${cookie}` } : {},
  })
}

describe('proxy · session revocation', () => {
  let proxy: typeof import('./proxy').default
  let previous: string | undefined

  beforeAll(async () => {
    previous = process.env.OPS_AUTH_SECRET
    process.env.OPS_AUTH_SECRET = SECRET
    proxy = (await import('./proxy')).default
  })

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  afterAll(() => {
    if (previous === undefined) delete process.env.OPS_AUTH_SECRET
    else process.env.OPS_AUTH_SECRET = previous
  })

  it('lets a live session through, then redirects it once revoked and the cache has refreshed', async () => {
    const cookie = await sessionCookie({ sub: 'u1', kind: 'ops', role: 'owner', sid: SID })
    h.revoked = []
    const ok = await proxy(get('/today', cookie))
    expect(ok.status).toBe(200)
    const before = h.queries

    // Signed out from Devices: the proxy keeps serving its cached set until the TTL passes …
    h.revoked = [SID]
    for (let i = 0; i < 25; i++) expect((await proxy(get('/today', cookie))).status).toBe(200)
    expect(h.queries).toBe(before)

    // … then one query, and the revoked sid goes to sign-in with its cookie cleared.
    vi.advanceTimersByTime(60_000)
    const res = await proxy(get('/enquiries', cookie))
    expect(h.queries).toBe(before + 1)
    expect(res.status).toBe(307)
    const location = new URL(res.headers.get('location')!)
    expect(location.pathname).toBe('/sign-in')
    expect(location.searchParams.get('reason')).toBe('session_revoked')
    expect(res.headers.get('set-cookie') ?? '').toMatch(new RegExp(`${COOKIE}=;.*Max-Age=0`, 'i'))
    expect(res.headers.get('x-robots-tag')).toContain('noindex')

    // An API gets a 401, not a redirect.
    const api = await proxy(get('/api/health', cookie))
    expect(api.status).toBe(401)
  })

  it('never queries for public paths or requests without a token', async () => {
    const before = h.queries
    vi.advanceTimersByTime(120_000)
    await proxy(get('/sign-in'))
    const res = await proxy(get('/today'))
    expect(res.status).toBe(307)
    expect(new URL(res.headers.get('location')!).searchParams.get('reason')).toBeNull()
    expect(h.queries).toBe(before)
  })

  it('treats a token without sid, or of another kind, as no session', async () => {
    const noSid = await sessionCookie({ sub: 'u1', kind: 'ops', role: 'owner' })
    const res = await proxy(get('/today', noSid))
    expect(res.status).toBe(307)
    expect(new URL(res.headers.get('location')!).searchParams.get('reason')).toBe('session_ended')
    const staff = await sessionCookie({ sub: 'u1', kind: 'staff', sid: SID })
    expect((await proxy(get('/today', staff))).status).toBe(307)
  })

  it('answers a Server Action from an ended session with an action redirect, not a 307', async () => {
    // A 307 is followed by fetch, so the action got the sign-in page and the screen showed
    // "Couldn't load this page" (2026-11-24). The client turns x-action-redirect into a navigation.
    const ended = await sessionCookie({ sub: 'u1', kind: 'ops', role: 'owner' })
    const req = new NextRequest(new URL('/settings/mailboxes', 'http://localhost:3132'), {
      method: 'POST',
      headers: {
        cookie: `${COOKIE}=${ended}`,
        'next-action': '7f00aa',
        'content-type': 'text/plain',
      },
      body: '[]',
    })
    const res = await proxy(req)
    expect(res.status).toBe(200)
    expect(res.headers.get('location')).toBeNull()
    const [target, kind] = (res.headers.get('x-action-redirect') ?? '').split(';')
    const url = new URL(target!, 'http://localhost:3132')
    expect(url.pathname).toBe('/sign-in')
    expect(url.searchParams.get('reason')).toBe('session_ended')
    expect(url.searchParams.get('next')).toBe('/settings/mailboxes')
    expect(kind).toBe('replace')
    expect(res.headers.get('set-cookie') ?? '').toMatch(new RegExp(`${COOKIE}=;.*Max-Age=0`, 'i'))
    expect(res.headers.get('x-robots-tag')).toContain('noindex')

    // A plain form POST without Next-Action still gets the ordinary redirect.
    const plain = new NextRequest(new URL('/settings/mailboxes', 'http://localhost:3132'), {
      method: 'POST',
      headers: { cookie: `${COOKIE}=${ended}` },
    })
    expect((await proxy(plain)).status).toBe(307)
  })
})

describe('proxy · client pages (S18-T01)', () => {
  let proxy: typeof import('./proxy').default

  beforeAll(async () => {
    proxy = (await import('./proxy')).default
  })

  it('serves client paths without a session, with the client headers', async () => {
    for (const p of [
      '/q/not-a-token',
      '/q/not-a-token/pdf',
      '/q/x/accept',
      '/d/x',
      '/s/x',
      '/u/x',
    ]) {
      const res = await proxy(get(p))
      expect({ p, status: res.status }).toEqual({ p, status: 200 })
      expect(res.headers.get('x-robots-tag')).toContain('noindex, nofollow, noarchive')
      expect(res.headers.get('referrer-policy')).toBe('no-referrer')
      expect(res.headers.get('cache-control')).toBe('private, no-store')
      expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    }
  })

  it('keeps console paths default-deny', async () => {
    for (const p of ['/today', '/documents/x/share', '/qa']) {
      const res = await proxy(get(p))
      expect({ p, status: res.status }).toEqual({ p, status: 307 })
      expect(res.headers.get('location')).toContain('/sign-in')
    }
  })

  it('S37: relays the Sentry tunnel only for our own DSN', async () => {
    const before = process.env.NEXT_PUBLIC_SENTRY_DSN
    try {
      delete process.env.NEXT_PUBLIC_SENTRY_DSN
      expect((await proxy(get('/monitoring?o=1&p=2'))).status).toBe(404)
      process.env.NEXT_PUBLIC_SENTRY_DSN = 'https://k@o11.ingest.sentry.io/22'
      expect((await proxy(get('/monitoring?o=99&p=22'))).status).toBe(404)
      const ours = await proxy(get('/monitoring?o=11&p=22'))
      expect(ours.status).toBe(200)
      expect(ours.headers.get('content-security-policy')).not.toMatch(/connect-src[^;]*sentry/)
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_SENTRY_DSN
      else process.env.NEXT_PUBLIC_SENTRY_DSN = before
    }
  })

  it('on the docs host, 404s every console path and serves client paths', async () => {
    const prev = process.env.OPS_DOCS_HOST
    process.env.OPS_DOCS_HOST = 'docs.example.test'
    try {
      const on = (p: string) =>
        new NextRequest(new URL(p, 'https://docs.example.test'), {
          headers: { host: 'docs.example.test' },
        })
      expect((await proxy(on('/today'))).status).toBe(404)
      expect((await proxy(on('/sign-in'))).status).toBe(404)
      expect((await proxy(on('/q/tok'))).status).toBe(200)
      expect((await proxy(get('/today'))).status).toBe(307)
    } finally {
      if (prev === undefined) delete process.env.OPS_DOCS_HOST
      else process.env.OPS_DOCS_HOST = prev
    }
  })
})

describe('proxy · client link gate (S18-T05)', () => {
  let proxy: typeof import('./proxy').default
  let sign: (lid: string) => string
  const SECRET = Buffer.alloc(48, 3).toString('base64')

  beforeAll(async () => {
    process.env.OPS_DOC_TOKEN_SECRET = SECRET
    proxy = (await import('./proxy')).default
    const { signDocToken } = await import('@indus/ops-core')
    const { createHmac } = await import('node:crypto')
    sign = (lid) =>
      signDocToken(
        { lid, exp: Math.floor(Date.now() / 1000) + 3600 },
        SECRET,
        (s, m) => new Uint8Array(createHmac('sha256', s).update(m).digest())
      )
  })

  afterAll(() => {
    delete process.env.OPS_DOC_TOKEN_SECRET
  })

  it('answers a malformed or forged token with a 404 rewrite to the "not valid" page', async () => {
    for (const p of [
      '/q/short',
      '/q/abc.def',
      '/d/x.y/',
      '/q/eyJhIjoxfQ.AAAA/accept',
      '/s/nonsense',
    ]) {
      const res = await proxy(get(p))
      expect({ p, status: res.status }).toEqual({ p, status: 404 })
      expect(res.headers.get('x-middleware-rewrite')).toContain('/link-not-valid')
      expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    }
  })

  it('passes a token Ops signed, under any client prefix (the row decides the rest)', async () => {
    const t = sign('AAAAAAAAAAAAAAAAAAAAAA')
    for (const p of [`/q/${t}`, `/q/${t}/accept`, `/d/${t}`, `/s/${t}`]) {
      const res = await proxy(get(p))
      expect({ p, status: res.status }).toEqual({ p, status: 200 })
    }
    expect((await proxy(get('/q/legacy/Q-2026-ABCD'))).status).toBe(200)
  })
})
