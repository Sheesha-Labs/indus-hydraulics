/**
 * Client document link tokens (S18-T01, ADR-16, C20, C27). A link opens one document only; the HMAC proves Ops
 * minted it, the `ops.share_link` row (found by `lid`) decides whether it still opens.
 *
 *   token = b64url(JSON {typ:'ops-doc', v:1, lid, exp}) + "." + b64url(HMAC-SHA256(secret, "ops-doc.v1." + payload))
 *
 * The "ops-doc.v1." prefix in the MAC input is the domain separator: the website's quote tokens MAC the bare
 * payload, so a signature made for one never verifies as the other even under the same secret (the twin test in
 * packages/ops-crosscheck proves both directions). The token never carries a client name, number or email.
 *
 * Pure: the HMAC is passed in (the server gives node:crypto's; ops-core imports nothing with I/O). Verification
 * never throws, compares MACs in constant time, tries the current secret and then the previous one (rotation).
 */
export const DOC_TOKEN_TYPE = 'ops-doc'
export const DOC_TOKEN_VERSION = 1
const MAC_PREFIX = 'ops-doc.v1.'

/** HMAC-SHA256(secret, message) → the 32 raw bytes. */
export type DocMac = (secret: string, message: string) => Uint8Array

export interface DocTokenClaims {
  /** The link id: 16 random bytes, base64url (22 characters). */
  lid: string
  /** Expiry, Unix seconds. */
  exp: number
}

/**
 * `expired` still names the link: its signature is good, and the row decides what the client sees (the console
 * may have extended the expiry since this token was signed, and an expired link offers a fresh-link request).
 */
export type DocTokenCheck =
  | { ok: true; lid: string; exp: number }
  | { ok: false; reason: 'expired'; lid: string; exp: number }
  | { ok: false; reason: 'malformed' | 'bad_signature' | 'wrong_type' }

const LID = /^[A-Za-z0-9_-]{16,64}$/
const B64URL = /^[A-Za-z0-9_-]+$/

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** base64url without padding, of raw bytes. */
export function bytesToB64url(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!
    const b = bytes[i + 1]
    const c = bytes[i + 2]
    out += ALPHABET[a >> 2]
    out += ALPHABET[((a & 3) << 4) | ((b ?? 0) >> 4)]
    if (b !== undefined) out += ALPHABET[((b & 15) << 2) | ((c ?? 0) >> 6)]
    if (c !== undefined) out += ALPHABET[c & 63]
  }
  return out
}

/** Strict base64url decode (no padding, no other characters); null when it is not one. */
export function b64urlToBytes(s: string): Uint8Array | null {
  if (!B64URL.test(s) || s.length % 4 === 1) return null
  const out: number[] = []
  let buf = 0
  let bits = 0
  for (const ch of s) {
    buf = (buf << 6) | ALPHABET.indexOf(ch)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buf >> bits) & 0xff)
    }
  }
  // Leftover bits must be zero, or two strings would decode to the same bytes.
  if (bits > 0 && (buf & ((1 << bits) - 1)) !== 0) return null
  return Uint8Array.from(out)
}

const utf8 = (s: string) => new TextEncoder().encode(s)

/** Constant-time comparison of two byte arrays; unequal lengths are unequal without an early exit on content. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  const n = Math.max(a.length, b.length)
  let diff = a.length ^ b.length
  for (let i = 0; i < n; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0)
  return diff === 0
}

export function docTokenMacInput(payloadB64: string): string {
  return MAC_PREFIX + payloadB64
}

export function signDocToken(claims: DocTokenClaims, secret: string, mac: DocMac): string {
  if (!LID.test(claims.lid)) throw new Error('lid must be base64url')
  if (!Number.isInteger(claims.exp) || claims.exp <= 0) throw new Error('exp must be Unix seconds')
  const payload = bytesToB64url(
    utf8(
      JSON.stringify({
        typ: DOC_TOKEN_TYPE,
        v: DOC_TOKEN_VERSION,
        lid: claims.lid,
        exp: claims.exp,
      })
    )
  )
  return `${payload}.${bytesToB64url(mac(secret, docTokenMacInput(payload)))}`
}

/**
 * Check a token. `now` in milliseconds. Order: shape, signature (current then previous secret, both always
 * computed), type and version, then expiry. A token that is not ours says `bad_signature`, never why.
 */
export function verifyDocToken(
  token: string,
  secrets: { current: string; previous?: string | null | undefined },
  nowMs: number,
  mac: DocMac
): DocTokenCheck {
  if (typeof token !== 'string' || token.length > 512) return { ok: false, reason: 'malformed' }
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'malformed' }
  const [payload, sig] = parts as [string, string]
  const given = b64urlToBytes(sig)
  const body = b64urlToBytes(payload)
  if (!given || !body) return { ok: false, reason: 'malformed' }
  const input = docTokenMacInput(payload)
  let matched = sameBytes(given, mac(secrets.current, input))
  if (secrets.previous) matched = sameBytes(given, mac(secrets.previous, input)) || matched
  if (!matched) return { ok: false, reason: 'bad_signature' }
  let claims: unknown
  try {
    claims = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
  } catch {
    return { ok: false, reason: 'malformed' }
  }
  const c = (claims ?? {}) as { typ?: unknown; v?: unknown; lid?: unknown; exp?: unknown }
  if (c.typ !== DOC_TOKEN_TYPE || c.v !== DOC_TOKEN_VERSION)
    return { ok: false, reason: 'wrong_type' }
  if (
    typeof c.lid !== 'string' ||
    !LID.test(c.lid) ||
    typeof c.exp !== 'number' ||
    !Number.isInteger(c.exp)
  )
    return { ok: false, reason: 'malformed' }
  if (c.exp * 1000 <= nowMs) return { ok: false, reason: 'expired', lid: c.lid, exp: c.exp }
  return { ok: true, lid: c.lid, exp: c.exp }
}

/** The path prefix a link of this kind lives under (ADR-16: /q quotation, /d order documents, /s order status). */
export type LinkPrefix = '/q' | '/d' | '/s'

export type ShareKind =
  | 'quotation'
  | 'order_acknowledgement'
  | 'proforma_invoice'
  | 'tax_invoice'
  | 'delivery_note'
  | 'order_status'

export const SHARE_KINDS: readonly ShareKind[] = [
  'quotation',
  'order_acknowledgement',
  'proforma_invoice',
  'tax_invoice',
  'delivery_note',
  'order_status',
]

export function prefixForKind(kind: ShareKind): LinkPrefix {
  return kind === 'quotation' ? '/q' : kind === 'order_status' ? '/s' : '/d'
}
