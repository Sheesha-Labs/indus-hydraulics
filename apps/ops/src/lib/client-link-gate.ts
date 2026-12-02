import { createHmac } from 'node:crypto'
import { verifyDocToken, type DocMac } from '@indus/ops-core'

/**
 * The proxy's first look at a client document link (S18-T05, board 231): a token that is malformed or not signed by
 * Ops never reaches a page, it is rewritten to "This link is not valid" with HTTP 404 (a streamed page cannot set a
 * 404 once it has started). No database, no session: the HMAC only. An expired signature passes on: the link row
 * decides (the expiry may have been extended), and an expired link offers a fresh-link request.
 */
const PATH = /^\/(q|d|s)\/([^/]+)(?:\/(?:accept|changes))?\/?$/

const mac: DocMac = (secret, message) =>
  new Uint8Array(createHmac('sha256', secret).update(message).digest())

export function clientLinkRefused(
  pathname: string,
  secrets: { current: string | undefined; previous?: string | undefined }
): boolean {
  const m = PATH.exec(pathname)
  if (!m) return false
  if (m[2] === 'legacy') return false
  // Without a secret the page itself answers "not valid" (no link can have been made).
  if (!secrets.current) return false
  const r = verifyDocToken(
    decodeURIComponent(m[2]!),
    { current: secrets.current, previous: secrets.previous },
    Date.now(),
    mac
  )
  return !r.ok && r.reason !== 'expired'
}
