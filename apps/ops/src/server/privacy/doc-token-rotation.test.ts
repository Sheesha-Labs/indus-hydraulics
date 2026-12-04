import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { signDocToken, verifyDocToken } from '@indus/ops-core'

/** S34-T06: a link signed with the previous secret verifies while it is set, and fails once it is removed. */
const mac = (secret: string, input: string) =>
  new Uint8Array(createHmac('sha256', secret).update(input).digest())

describe('document link secret rotation', () => {
  const token = signDocToken(
    { lid: 'AbCdEf0123456789xyz', exp: Math.floor(Date.now() / 1000) + 3600 },
    'old-secret-value-0123456789',
    mac
  )
  it('verifies with the previous secret during the overlap', () => {
    expect(
      verifyDocToken(
        token,
        { current: 'new-secret-value-0123456789', previous: 'old-secret-value-0123456789' },
        Date.now(),
        mac
      ).ok
    ).toBe(true)
  })
  it('fails once the previous secret is dropped', () => {
    expect(
      verifyDocToken(token, { current: 'new-secret-value-0123456789' }, Date.now(), mac)
    ).toEqual({ ok: false, reason: 'bad_signature' })
  })
})
