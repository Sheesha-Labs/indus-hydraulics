/**
 * The old website's quotation links (S21-T07, ADR-16): `/quote/<RFQ code>?token=` now redirects to Operations'
 * `/q/legacy/<code>`, with the token untouched. Verification only (Operations never signs one):
 *
 *   token = b64url(JSON {typ:'quote', rfq:<code>, exp:<ms>}) + "." + b64url(HMAC-SHA256(secret, payload))
 *
 * The MAC covers the bare payload (no domain prefix, unlike Operations' own `ops-doc.v1.` tokens), so neither kind
 * verifies as the other. Tokens minted before the website split their secret carry no `typ`; they expired by
 * 2026-10-14, so a missing typ is now refused. Pure: the HMAC is passed in; constant-time comparison; never throws.
 */
import { b64urlToBytes, sameBytes, type DocMac } from './doc-token'

export type LegacyQuoteTokenResult =
  { ok: true } | { ok: false; reason: 'malformed' | 'bad_signature' | 'expired' | 'wrong_code' }

export function verifyLegacyQuoteToken(
  token: string | null | undefined,
  code: string,
  secrets: readonly string[],
  mac: DocMac,
  now: number = Date.now()
): LegacyQuoteTokenResult {
  if (!token || token.length > 1024) return { ok: false, reason: 'malformed' }
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'malformed' }
  const [payload, sig] = parts as [string, string]
  const given = b64urlToBytes(sig)
  if (!given) return { ok: false, reason: 'malformed' }
  let matched = false
  for (const s of secrets) if (s && sameBytes(given, mac(s, payload))) matched = true
  if (!matched) return { ok: false, reason: 'bad_signature' }
  const raw = b64urlToBytes(payload)
  if (!raw) return { ok: false, reason: 'malformed' }
  let claims: { typ?: unknown; rfq?: unknown; exp?: unknown }
  try {
    claims = JSON.parse(new TextDecoder().decode(raw)) as typeof claims
  } catch {
    return { ok: false, reason: 'malformed' }
  }
  if (claims.typ !== 'quote' || typeof claims.rfq !== 'string' || typeof claims.exp !== 'number')
    return { ok: false, reason: 'malformed' }
  if (now > claims.exp) return { ok: false, reason: 'expired' }
  if (claims.rfq !== code) return { ok: false, reason: 'wrong_code' }
  return { ok: true }
}
