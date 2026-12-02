import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { parseResendEvent, verifySvix } from './svix'

// A made-up test secret (whsec_ + base64 of fixed bytes); never a real one.
const RAW = Buffer.from('test-secret-for-the-svix-verifier-0001')
const SECRET = `whsec_${RAW.toString('base64')}`
const NOW = 1_764_700_000
const BODY = JSON.stringify({
  type: 'email.delivered',
  data: { email_id: 'em_123', to: ['x@example.test'] },
})

function sign(id: string, ts: number, body: string, key = RAW) {
  return createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64')
}

describe('verifySvix', () => {
  it('accepts a valid signature', () => {
    expect(
      verifySvix(
        SECRET,
        { id: 'msg_1', timestamp: String(NOW), signature: `v1,${sign('msg_1', NOW, BODY)}` },
        BODY,
        NOW
      )
    ).toEqual({ ok: true })
  })

  it('accepts any v1 entry while a secret rotates', () => {
    const other = sign('msg_1', NOW, BODY, Buffer.from('previous-secret'))
    const sig = `v1,${other} v1,${sign('msg_1', NOW, BODY)}`
    expect(
      verifySvix(SECRET, { id: 'msg_1', timestamp: String(NOW), signature: sig }, BODY, NOW).ok
    ).toBe(true)
  })

  it('refuses a body changed after signing', () => {
    const sig = `v1,${sign('msg_1', NOW, BODY)}`
    expect(
      verifySvix(
        SECRET,
        { id: 'msg_1', timestamp: String(NOW), signature: sig },
        BODY.replace('delivered', 'bounced'),
        NOW
      )
    ).toEqual({ ok: false, why: 'signature' })
  })

  it('refuses another id, a wrong secret and a non-v1 scheme', () => {
    const sig = `v1,${sign('msg_1', NOW, BODY)}`
    expect(
      verifySvix(SECRET, { id: 'msg_2', timestamp: String(NOW), signature: sig }, BODY, NOW).ok
    ).toBe(false)
    expect(
      verifySvix(
        'whsec_d3Jvbmc=',
        { id: 'msg_1', timestamp: String(NOW), signature: sig },
        BODY,
        NOW
      ).ok
    ).toBe(false)
    expect(
      verifySvix(
        SECRET,
        { id: 'msg_1', timestamp: String(NOW), signature: sig.replace('v1,', 'v2,') },
        BODY,
        NOW
      ).ok
    ).toBe(false)
  })

  it('refuses a timestamp more than five minutes off, either way', () => {
    for (const ts of [NOW - 301, NOW + 301]) {
      const sig = `v1,${sign('msg_1', ts, BODY)}`
      expect(
        verifySvix(SECRET, { id: 'msg_1', timestamp: String(ts), signature: sig }, BODY, NOW)
      ).toEqual({
        ok: false,
        why: 'stale',
      })
    }
    const edge = NOW - 300
    expect(
      verifySvix(
        SECRET,
        { id: 'msg_1', timestamp: String(edge), signature: `v1,${sign('msg_1', edge, BODY)}` },
        BODY,
        NOW
      ).ok
    ).toBe(true)
  })

  it('refuses missing headers', () => {
    expect(
      verifySvix(SECRET, { id: null, timestamp: String(NOW), signature: 'v1,x' }, BODY, NOW)
    ).toEqual({
      ok: false,
      why: 'headers',
    })
  })
})

describe('parseResendEvent', () => {
  it('keeps only the type and the email id', () => {
    expect(parseResendEvent(BODY)).toEqual({ type: 'email.delivered', emailId: 'em_123' })
  })
  it.each([
    'not json',
    '{}',
    '{"type":"contact.created","data":{"email_id":"x"}}',
    '{"type":"email.sent"}',
  ])('drops %s', (b) => {
    expect(parseResendEvent(b)).toBeNull()
  })
})
