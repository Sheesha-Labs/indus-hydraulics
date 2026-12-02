/* eslint-disable no-restricted-imports -- the one place both token families meet (apps/ops/CLAUDE.md §3.7) */
import { createHmac, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { signQuoteAccessToken, verifyQuoteAccessToken } from '@indus/domain'
import { signDocToken, verifyDocToken, type DocMac } from '@indus/ops-core'
/* eslint-enable no-restricted-imports */

/**
 * S18-T01 (ADR-16): the website's quote-access tokens (/quote/<code>?token=) and Ops's client document tokens
 * (/q/<token>) share a wire shape (base64url JSON "." base64url HMAC-SHA256). Each must fail the other's check,
 * in both directions, with the same secret and with different ones. The Ops MAC input carries the
 * "ops-doc.v1." domain separator and its payload a typ the website never issues; the website MACs the bare
 * payload and checks its own typ. This package is test-only and imported by nothing, so neither Vercel project
 * rebuilds for it.
 */
const mac: DocMac = (secret, message) =>
  new Uint8Array(createHmac('sha256', secret).update(message).digest())

const X = 'shared-secret-value-used-by-both-sides-0001'
const Y = 'a-different-secret-value-for-the-other-side-0002'
const RFQ = 'RFQ-2026-0001'
const lid = () => randomBytes(16).toString('base64url')
const inAnHour = () => Math.floor(Date.now() / 1000) + 3600

let prevQuote: string | undefined
let prevPreview: string | undefined

beforeEach(() => {
  prevQuote = process.env.QUOTE_TOKEN_SECRET
  prevPreview = process.env.PREVIEW_TOKEN_SECRET
  delete process.env.PREVIEW_TOKEN_SECRET
})

afterEach(() => {
  if (prevQuote === undefined) delete process.env.QUOTE_TOKEN_SECRET
  else process.env.QUOTE_TOKEN_SECRET = prevQuote
  if (prevPreview === undefined) delete process.env.PREVIEW_TOKEN_SECRET
  else process.env.PREVIEW_TOKEN_SECRET = prevPreview
})

describe('each family still verifies its own tokens', () => {
  test('website quote token', () => {
    process.env.QUOTE_TOKEN_SECRET = X
    expect(verifyQuoteAccessToken(signQuoteAccessToken(RFQ), RFQ)).toEqual({ valid: true })
  })

  test('Ops document token', () => {
    const t = signDocToken({ lid: lid(), exp: inAnHour() }, X, mac)
    expect(verifyDocToken(t, { current: X }, Date.now(), mac).ok).toBe(true)
  })
})

describe('a website quote token is never an Ops document token', () => {
  test('same secret', () => {
    process.env.QUOTE_TOKEN_SECRET = X
    const website = signQuoteAccessToken(RFQ)
    expect(verifyDocToken(website, { current: X }, Date.now(), mac)).toEqual({
      ok: false,
      reason: 'bad_signature',
    })
  })

  test('same secret, offered as the previous Ops secret too', () => {
    process.env.QUOTE_TOKEN_SECRET = X
    const website = signQuoteAccessToken(RFQ)
    expect(verifyDocToken(website, { current: Y, previous: X }, Date.now(), mac).ok).toBe(false)
  })

  test('different secrets', () => {
    process.env.QUOTE_TOKEN_SECRET = Y
    const website = signQuoteAccessToken(RFQ)
    expect(verifyDocToken(website, { current: X }, Date.now(), mac).ok).toBe(false)
  })
})

describe('an Ops document token is never a website quote token', () => {
  test('same secret', () => {
    process.env.QUOTE_TOKEN_SECRET = X
    const ops = signDocToken({ lid: lid(), exp: inAnHour() }, X, mac)
    const r = verifyQuoteAccessToken(ops, RFQ)
    expect(r.valid).toBe(false)
    expect(r.valid ? null : r.reason).toBe('bad-signature')
  })

  test('same secret, whatever code it is checked against', () => {
    process.env.QUOTE_TOKEN_SECRET = X
    const id = lid()
    const ops = signDocToken({ lid: id, exp: inAnHour() }, X, mac)
    expect(verifyQuoteAccessToken(ops, id).valid).toBe(false)
    expect(verifyQuoteAccessToken(ops, '').valid).toBe(false)
  })

  test('different secrets', () => {
    process.env.QUOTE_TOKEN_SECRET = Y
    const ops = signDocToken({ lid: lid(), exp: inAnHour() }, X, mac)
    expect(verifyQuoteAccessToken(ops, RFQ).valid).toBe(false)
  })
})

describe('a payload re-signed the other way is still refused', () => {
  test('website payload with an Ops-style MAC fails on type', () => {
    process.env.QUOTE_TOKEN_SECRET = X
    const [payload] = signQuoteAccessToken(RFQ).split('.') as [string]
    const sig = Buffer.from(mac(X, `ops-doc.v1.${payload}`)).toString('base64url')
    expect(verifyDocToken(`${payload}.${sig}`, { current: X }, Date.now(), mac)).toEqual({
      ok: false,
      reason: 'wrong_type',
    })
  })

  test('Ops payload with a website-style MAC fails on type', () => {
    process.env.QUOTE_TOKEN_SECRET = X
    const [payload] = signDocToken({ lid: lid(), exp: inAnHour() }, X, mac).split('.') as [string]
    const sig = createHmac('sha256', X).update(payload).digest('base64url')
    const r = verifyQuoteAccessToken(`${payload}.${sig}`, RFQ)
    expect(r.valid ? null : r.reason).toBe('wrong-type')
  })
})
