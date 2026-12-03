import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { verifyLegacyQuoteToken } from './legacy-quote-token'

const SECRET = 'website-quote-secret-for-tests'
const mac = (secret: string, message: string) =>
  new Uint8Array(createHmac('sha256', secret).update(message).digest())
const b64url = (b: Buffer) =>
  b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
/** The website's own signing (packages/domain quote-access-token), rebuilt here: Operations never signs one. */
function sign(claims: object, secret = SECRET): string {
  const payload = b64url(Buffer.from(JSON.stringify(claims)))
  return `${payload}.${b64url(createHmac('sha256', secret).update(payload).digest())}`
}
const NOW = Date.parse('2026-12-10T08:00:00Z')
const good = sign({ typ: 'quote', rfq: 'RFQ-2026-0042', exp: NOW + 86_400_000 })

describe('legacy quotation link token', () => {
  it('verifies a website token for its code', () => {
    expect(verifyLegacyQuoteToken(good, 'RFQ-2026-0042', [SECRET], mac, NOW)).toEqual({ ok: true })
    expect(
      verifyLegacyQuoteToken(good, 'RFQ-2026-0042', ['rotated-out', SECRET], mac, NOW)
    ).toEqual({ ok: true })
  })
  it('refuses each way a link can be wrong', () => {
    const v = (t: string | null, code = 'RFQ-2026-0042') =>
      verifyLegacyQuoteToken(t, code, [SECRET], mac, NOW)
    expect(v(null)).toEqual({ ok: false, reason: 'malformed' })
    expect(v('nodot')).toEqual({ ok: false, reason: 'malformed' })
    expect(v(sign({ typ: 'quote', rfq: 'RFQ-2026-0042', exp: NOW + 1 }, 'another-secret'))).toEqual(
      {
        ok: false,
        reason: 'bad_signature',
      }
    )
    expect(v(`${good.split('.')[0]}x.${good.split('.')[1]}`)).toEqual({
      ok: false,
      reason: 'bad_signature',
    })
    expect(v(sign({ typ: 'quote', rfq: 'RFQ-2026-0042', exp: NOW - 1 }))).toEqual({
      ok: false,
      reason: 'expired',
    })
    expect(v(good, 'RFQ-2026-0043')).toEqual({ ok: false, reason: 'wrong_code' })
    expect(v(sign({ rfq: 'RFQ-2026-0042', exp: NOW + 1 }))).toEqual({
      ok: false,
      reason: 'malformed',
    })
    expect(v(sign({ typ: 'preview', rfq: 'RFQ-2026-0042', exp: NOW + 1 }))).toEqual({
      ok: false,
      reason: 'malformed',
    })
  })
  it('never verifies an Operations document token as a website one', () => {
    const payload = b64url(
      Buffer.from(JSON.stringify({ typ: 'quote', rfq: 'RFQ-2026-0042', exp: NOW + 1 }))
    )
    const opsSig = b64url(createHmac('sha256', SECRET).update(`ops-doc.v1.${payload}`).digest())
    expect(
      verifyLegacyQuoteToken(`${payload}.${opsSig}`, 'RFQ-2026-0042', [SECRET], mac, NOW)
    ).toEqual({
      ok: false,
      reason: 'bad_signature',
    })
  })
})
