/**
 * Send failures, classified the same way everywhere (S36-T03, board 222). Before the body leaves, nothing reached
 * Google; after it leaves, a timeout or a reset means nobody can tell (ambiguous — a person checks Sent in Gmail);
 * a delivery report (DSN) says what the recipient's server did. Nothing here retries: every retry is a person's
 * click and a new outbound row. Pure.
 */
export type SendFailureKind =
  | 'not_dispatched'
  | 'mailbox_unavailable'
  | 'rejected_recipient'
  | 'rejected_spam'
  | 'too_large'
  | 'bounced'
  | 'ambiguous'
  | 'stale'
  | 'render_failed'

export interface SendErrorInput {
  phase: 'before_dispatch' | 'during_dispatch' | 'after_dispatch'
  httpStatus?: number
  gmailReason?: string
  errorCode?: string
  /** The request body had left this process. */
  bodySent: boolean
  /** A delivery status notification: its status code (5.1.1) and diagnostic text. */
  dsn?: { status: string; diagnostic?: string }
}

export interface SendFailure {
  kind: SendFailureKind
  smtpCode?: string
  /** Every failure waits for a person; nothing is retried on its own. */
  retryable: 'person'
  whatWasSent: 'nothing' | 'unknown' | 'sent_then_returned'
}

const TOKEN = /invalid_grant|unauthorized|token|auth/i
const SIZE = /too large|size|exceeds/i
const RECIPIENT = /invalid.*(to|cc|bcc|recipient|address|header)|recipient/i

/** Null for a transient delivery report (4.x.x): Gmail keeps trying, there is no card. */
export function classifySendError(e: SendErrorInput): SendFailure | null {
  if (e.dsn) {
    const s = e.dsn.status.trim()
    const d = e.dsn.diagnostic ?? ''
    if (s.startsWith('4')) return null
    const smtpCode = s
    if (s === '5.3.4' || /\b552\b/.test(d) || SIZE.test(d))
      return { kind: 'too_large', smtpCode, retryable: 'person', whatWasSent: 'sent_then_returned' }
    if (s.startsWith('5.7') || (/\b550\b/.test(d) && /5\.7\.|spam|policy|blocked|reject/i.test(d)))
      return {
        kind: 'rejected_spam',
        smtpCode,
        retryable: 'person',
        whatWasSent: 'sent_then_returned',
      }
    return { kind: 'bounced', smtpCode, retryable: 'person', whatWasSent: 'sent_then_returned' }
  }
  const text = `${e.gmailReason ?? ''} ${e.errorCode ?? ''}`
  if (!e.bodySent || e.phase === 'before_dispatch') {
    if (e.httpStatus === 401 || TOKEN.test(text))
      return { kind: 'mailbox_unavailable', retryable: 'person', whatWasSent: 'nothing' }
    if (e.httpStatus === 413 || SIZE.test(text))
      return { kind: 'too_large', retryable: 'person', whatWasSent: 'nothing' }
    return { kind: 'not_dispatched', retryable: 'person', whatWasSent: 'nothing' }
  }
  if (e.httpStatus !== undefined && e.httpStatus >= 400 && e.httpStatus < 500) {
    if (e.httpStatus === 401 || e.httpStatus === 403)
      return { kind: 'mailbox_unavailable', retryable: 'person', whatWasSent: 'nothing' }
    if (e.httpStatus === 413 || SIZE.test(text))
      return { kind: 'too_large', retryable: 'person', whatWasSent: 'nothing' }
    if (e.httpStatus === 400 && RECIPIENT.test(text))
      return { kind: 'rejected_recipient', retryable: 'person', whatWasSent: 'nothing' }
    if (e.httpStatus === 429)
      return { kind: 'not_dispatched', retryable: 'person', whatWasSent: 'nothing' }
    return { kind: 'rejected_recipient', retryable: 'person', whatWasSent: 'nothing' }
  }
  // 5xx, a timeout or a dropped connection (ECONNRESET, socket hang up) after the body left: it may or may not
  // have gone. A person checks Sent in Gmail.
  return { kind: 'ambiguous', retryable: 'person', whatWasSent: 'unknown' }
}
