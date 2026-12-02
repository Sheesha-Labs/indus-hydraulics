import { createHmac, randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  b64urlToBytes,
  bytesToB64url,
  prefixForKind,
  sameBytes,
  signDocToken,
  verifyDocToken,
  type DocMac,
} from './doc-token'

const mac: DocMac = (secret, message) =>
  new Uint8Array(createHmac('sha256', secret).update(message).digest())

const CURRENT = 'current-secret-that-is-long-enough-to-sign-with'
const PREVIOUS = 'previous-secret-that-was-in-use-before-rotation'
const NOW = Date.UTC(2026, 11, 2, 10, 0, 0)
const lid = () => randomBytes(16).toString('base64url')
const exp = Math.floor(NOW / 1000) + 3600

describe('doc token', () => {
  it('round-trips and carries only typ, v, lid and exp', () => {
    const id = lid()
    const t = signDocToken({ lid: id, exp }, CURRENT, mac)
    expect(verifyDocToken(t, { current: CURRENT }, NOW, mac)).toEqual({ ok: true, lid: id, exp })
    const claims = JSON.parse(Buffer.from(t.split('.')[0]!, 'base64url').toString('utf8'))
    expect(Object.keys(claims).sort()).toEqual(['exp', 'lid', 'typ', 'v'])
    expect(claims).toMatchObject({ typ: 'ops-doc', v: 1 })
  })

  it('base64url matches node for every length', () => {
    for (let n = 1; n < 40; n++) {
      const b = randomBytes(n)
      expect(bytesToB64url(b)).toBe(b.toString('base64url'))
      expect(Buffer.from(b64urlToBytes(b.toString('base64url'))!)).toEqual(b)
    }
  })

  it('refuses a tampered payload', () => {
    const t = signDocToken({ lid: lid(), exp }, CURRENT, mac)
    const other = signDocToken({ lid: lid(), exp }, CURRENT, mac)
    const forged = `${other.split('.')[0]}.${t.split('.')[1]}`
    expect(verifyDocToken(forged, { current: CURRENT }, NOW, mac)).toEqual({
      ok: false,
      reason: 'bad_signature',
    })
  })

  it('refuses a tampered or truncated signature', () => {
    const t = signDocToken({ lid: lid(), exp }, CURRENT, mac)
    const [p, s] = t.split('.') as [string, string]
    const flipped = `${p}.${s[0] === 'A' ? 'B' : 'A'}${s.slice(1)}`
    expect(verifyDocToken(flipped, { current: CURRENT }, NOW, mac).ok).toBe(false)
    expect(verifyDocToken(`${p}.${s.slice(0, 20)}`, { current: CURRENT }, NOW, mac)).toEqual({
      ok: false,
      reason: 'bad_signature',
    })
  })

  it('refuses another secret, accepts the previous one after rotation', () => {
    const old = signDocToken({ lid: lid(), exp }, PREVIOUS, mac)
    expect(verifyDocToken(old, { current: CURRENT }, NOW, mac).ok).toBe(false)
    expect(verifyDocToken(old, { current: CURRENT, previous: PREVIOUS }, NOW, mac).ok).toBe(true)
  })

  it('refuses a signed payload of another type or version', () => {
    for (const claims of [
      { typ: 'quote', v: 1, lid: lid(), exp },
      { typ: 'ops-doc', v: 2, lid: lid(), exp },
      { typ: 'ops-file', fid: lid(), exp },
    ]) {
      const p = Buffer.from(JSON.stringify(claims)).toString('base64url')
      const s = Buffer.from(mac(CURRENT, `ops-doc.v1.${p}`)).toString('base64url')
      expect(verifyDocToken(`${p}.${s}`, { current: CURRENT }, NOW, mac)).toEqual({
        ok: false,
        reason: 'wrong_type',
      })
    }
  })

  it('refuses an expired token', () => {
    const id = lid()
    const t = signDocToken({ lid: id, exp: Math.floor(NOW / 1000) }, CURRENT, mac)
    expect(verifyDocToken(t, { current: CURRENT }, NOW, mac)).toEqual({
      ok: false,
      reason: 'expired',
      lid: id,
      exp: Math.floor(NOW / 1000),
    })
  })

  it('never throws on malformed input', () => {
    for (const bad of [
      '',
      'nodot',
      'a.b.c',
      '.x',
      'x.',
      '!!!.???',
      'a'.repeat(600),
      `${Buffer.from('not json').toString('base64url')}.${'A'.repeat(43)}`,
      `${Buffer.from('{"typ":"ops-doc"').toString('base64url')}.zz`,
    ]) {
      const r = verifyDocToken(bad, { current: CURRENT }, NOW, mac)
      expect(r.ok).toBe(false)
    }
  })

  it('a valid signature over JSON that is not an object or misses fields is malformed or wrong type', () => {
    for (const body of ['null', '"x"', '{"typ":"ops-doc","v":1,"lid":"short","exp":1}']) {
      const p = Buffer.from(body).toString('base64url')
      const s = Buffer.from(mac(CURRENT, `ops-doc.v1.${p}`)).toString('base64url')
      expect(verifyDocToken(`${p}.${s}`, { current: CURRENT }, NOW, mac).ok).toBe(false)
    }
  })

  it('compares bytes in constant shape', () => {
    expect(sameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true)
    expect(sameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2, 0]))).toBe(false)
    expect(sameBytes(new Uint8Array([1, 3]), new Uint8Array([1, 2]))).toBe(false)
  })

  it('maps kinds to their path prefix', () => {
    expect(prefixForKind('quotation')).toBe('/q')
    expect(prefixForKind('proforma_invoice')).toBe('/d')
    expect(prefixForKind('delivery_note')).toBe('/d')
    expect(prefixForKind('order_status')).toBe('/s')
  })
})
