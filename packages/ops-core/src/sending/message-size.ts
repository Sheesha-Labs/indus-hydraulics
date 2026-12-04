/**
 * How big a message will be on the wire (S36-T03): base64 grows attachments by 4/3 (plus line breaks every 76
 * characters), and headers and part boundaries add a little. Checked before any Google call. Pure.
 */
export const GMAIL_MAX_MESSAGE_BYTES = 25 * 1024 * 1024

export interface MimePartSize {
  bytes: number
  /** Attachments are base64-encoded; the body is quoted-printable or 7-bit (close to its size). */
  encoded: 'base64' | 'text'
}

const HEADERS = 2_048
const PER_PART = 256

export function estimateMimeBytes(parts: readonly MimePartSize[]): number {
  let total = HEADERS
  for (const p of parts) {
    const body = p.encoded === 'base64' ? Math.ceil(p.bytes / 3) * 4 : p.bytes
    const breaks = p.encoded === 'base64' ? Math.ceil(body / 76) * 2 : 0
    total += body + breaks + PER_PART
  }
  return total
}

export function tooLarge(parts: readonly MimePartSize[], limit = GMAIL_MAX_MESSAGE_BYTES): boolean {
  return estimateMimeBytes(parts) > limit
}
