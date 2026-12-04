import { describe, expect, it } from 'vitest'
import { scrubEvent } from './sentry-scrub'

describe('scrubEvent', () => {
  it('drops request bodies, cookies and auth headers', () => {
    const out = scrubEvent({
      request: {
        data: { password: 'p' },
        cookies: { 'indus.ops-session': 'jwt' },
        headers: { Cookie: 'a=b', Authorization: 'Bearer t', 'User-Agent': 'ua' },
      },
    })
    expect(out.request).toEqual({ headers: { 'User-Agent': 'ua' } })
  })

  it('removes body, html, text, raw, password, totp and token keys at any depth', () => {
    const out = scrubEvent({
      extra: {
        mail: { bodyHtml: '<p>x</p>', bodyText: 'x', subject: 'RFQ', raw: 'r' },
        auth: { password: 'p', totp: '123456', token: 't', userId: 'u1' },
        list: [{ html: 'h', id: 1 }],
      },
      contexts: { job: { id: 'ops.system.heartbeat', body: 'b' } },
    })
    expect(out.extra).toEqual({
      mail: { subject: 'RFQ' },
      auth: { userId: 'u1' },
      list: [{ id: 1 }],
    })
    expect(out.contexts).toEqual({ job: { id: 'ops.system.heartbeat' } })
  })

  it('S37-T07: redacts email addresses in messages, exceptions, extras and breadcrumbs; strips breadcrumb bodies', () => {
    const out = scrubEvent({
      message: 'send to buyer@example.com failed',
      exception: { values: [{ type: 'Error', value: 'rejected for a.b@example.co.uk' }] },
      extra: { to: 'someone@example.org', count: 2 },
      breadcrumbs: [
        {
          message: 'fetch mail for x@example.com',
          data: { body: 'secret mail body', html: '<p>x</p>', ok: true },
        },
      ],
    })
    expect(out.message).toBe('send to [email] failed')
    expect(out.exception!.values![0]!.value).toBe('rejected for [email]')
    expect(out.extra).toEqual({ to: '[email]', count: 2 })
    expect(out.breadcrumbs).toEqual([{ message: 'fetch mail for [email]', data: { ok: true } }])
    expect(JSON.stringify(out)).not.toMatch(/@example/)
  })

  it('S37-T07: pool exhaustion gets one fingerprint', () => {
    const p2024 = scrubEvent({
      exception: {
        values: [
          {
            type: 'PrismaClientKnownRequestError',
            value: 'P2024: Timed out fetching a new connection',
          },
        ],
      },
    })
    expect((p2024 as { fingerprint?: string[] }).fingerprint).toEqual(['db-pool-exhausted'])
    const emax = scrubEvent({ message: 'EMAXCONN max client connections reached' })
    expect((emax as { fingerprint?: string[] }).fingerprint).toEqual(['db-pool-exhausted'])
    expect(
      (scrubEvent({ message: 'something else' }) as { fingerprint?: string[] }).fingerprint
    ).toBeUndefined()
  })
})
