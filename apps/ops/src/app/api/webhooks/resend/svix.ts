import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Resend signs webhooks the Svix way (S19-T05): the signed content is `<svix-id>.<svix-timestamp>.<raw body>`,
 * HMAC-SHA256 with the base64 secret after its `whsec_` prefix, sent base64 in `svix-signature` as space-separated
 * `v1,<sig>` entries (several while a secret rotates). A timestamp more than five minutes off is refused, so a
 * captured request cannot be replayed later. Constant-time comparison. No database, no network.
 */
export const TOLERANCE_SECONDS = 5 * 60

export type SvixHeaders = { id: string | null; timestamp: string | null; signature: string | null }

export function verifySvix(
  secret: string,
  h: SvixHeaders,
  body: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): { ok: true } | { ok: false; why: 'headers' | 'stale' | 'signature' } {
  if (!h.id || !h.timestamp || !h.signature) return { ok: false, why: 'headers' }
  const ts = Number(h.timestamp)
  if (!Number.isInteger(ts) || Math.abs(nowSeconds - ts) > TOLERANCE_SECONDS)
    return { ok: false, why: 'stale' }
  const key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64')
  const expected = createHmac('sha256', key).update(`${h.id}.${h.timestamp}.${body}`).digest()
  for (const part of h.signature.split(' ')) {
    const [version, sig] = part.split(',')
    if (version !== 'v1' || !sig) continue
    const got = Buffer.from(sig, 'base64')
    if (got.length === expected.length && timingSafeEqual(got, expected)) return { ok: true }
  }
  return { ok: false, why: 'signature' }
}

/** The fields Ops reads from a Resend event: its type and the email id. Anything else in the payload is ignored. */
export function parseResendEvent(body: string): { type: string; emailId: string } | null {
  try {
    const j = JSON.parse(body) as { type?: unknown; data?: { email_id?: unknown } }
    const type = typeof j.type === 'string' ? j.type : null
    const emailId = typeof j.data?.email_id === 'string' ? j.data.email_id : null
    if (!type || !emailId || !/^email\.[a-z_]+$/.test(type) || emailId.length > 100) return null
    return { type, emailId }
  } catch {
    return null
  }
}
