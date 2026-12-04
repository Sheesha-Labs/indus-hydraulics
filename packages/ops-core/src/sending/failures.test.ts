import { describe, expect, it } from 'vitest'
import { classifySendError, type SendErrorInput } from './failure'
import { parseDsn } from './dsn'
import { estimateMimeBytes, GMAIL_MAX_MESSAGE_BYTES, tooLarge } from './message-size'

const before = (o: Partial<SendErrorInput> = {}): SendErrorInput => ({
  phase: 'before_dispatch',
  bodySent: false,
  ...o,
})
const after = (o: Partial<SendErrorInput> = {}): SendErrorInput => ({
  phase: 'during_dispatch',
  bodySent: true,
  ...o,
})
const dsn = (status: string, diagnostic = ''): SendErrorInput => ({
  phase: 'after_dispatch',
  bodySent: true,
  dsn: { status, diagnostic },
})

describe('send failures are classified one way (S36-T03)', () => {
  const rows: Array<[string, SendErrorInput, string | null, string | null]> = [
    ['401 before dispatch', before({ httpStatus: 401 }), 'mailbox_unavailable', 'nothing'],
    [
      'invalid_grant on refresh',
      before({ gmailReason: 'invalid_grant' }),
      'mailbox_unavailable',
      'nothing',
    ],
    [
      'token expired text',
      before({ errorCode: 'token expired' }),
      'mailbox_unavailable',
      'nothing',
    ],
    ['MIME build failed', before({ errorCode: 'mime build failed' }), 'not_dispatched', 'nothing'],
    [
      'missing file',
      before({ errorCode: 'ENOENT stored file missing' }),
      'not_dispatched',
      'nothing',
    ],
    ['too large before', before({ errorCode: 'message too large' }), 'too_large', 'nothing'],
    ['413 before', before({ httpStatus: 413 }), 'too_large', 'nothing'],
    [
      '400 invalid To header',
      after({ httpStatus: 400, gmailReason: 'Invalid To header' }),
      'rejected_recipient',
      'nothing',
    ],
    [
      '400 invalid recipient',
      after({ httpStatus: 400, gmailReason: 'invalid recipient address' }),
      'rejected_recipient',
      'nothing',
    ],
    [
      '400 other',
      after({ httpStatus: 400, gmailReason: 'bad request' }),
      'rejected_recipient',
      'nothing',
    ],
    ['401 during', after({ httpStatus: 401 }), 'mailbox_unavailable', 'nothing'],
    ['403 during', after({ httpStatus: 403 }), 'mailbox_unavailable', 'nothing'],
    ['413 during', after({ httpStatus: 413 }), 'too_large', 'nothing'],
    ['429 during', after({ httpStatus: 429 }), 'not_dispatched', 'nothing'],
    ['500 after body', after({ httpStatus: 500 }), 'ambiguous', 'unknown'],
    ['502 after body', after({ httpStatus: 502 }), 'ambiguous', 'unknown'],
    ['503 after body', after({ httpStatus: 503 }), 'ambiguous', 'unknown'],
    ['ECONNRESET after body', after({ errorCode: 'ECONNRESET' }), 'ambiguous', 'unknown'],
    ['socket hang up', after({ errorCode: 'socket hang up' }), 'ambiguous', 'unknown'],
    ['timeout after body', after({ errorCode: 'ETIMEDOUT' }), 'ambiguous', 'unknown'],
    ['no status after body', after(), 'ambiguous', 'unknown'],
    ['DSN 5.1.1', dsn('5.1.1', '550 5.1.1 user unknown'), 'bounced', 'sent_then_returned'],
    ['DSN 5.1.10', dsn('5.1.10'), 'bounced', 'sent_then_returned'],
    ['DSN 5.2.1', dsn('5.2.1', 'mailbox disabled'), 'bounced', 'sent_then_returned'],
    [
      'DSN 5.7.1',
      dsn('5.7.1', '550 5.7.1 message rejected as spam'),
      'rejected_spam',
      'sent_then_returned',
    ],
    ['DSN 5.7.26', dsn('5.7.26', 'unauthenticated'), 'rejected_spam', 'sent_then_returned'],
    [
      'DSN 550 policy text',
      dsn('5.0.0', '550 5.7.0 blocked by policy'),
      'rejected_spam',
      'sent_then_returned',
    ],
    ['DSN 5.3.4', dsn('5.3.4', 'message too big'), 'too_large', 'sent_then_returned'],
    [
      'DSN 552 size',
      dsn('5.2.3', '552 message size exceeds limit'),
      'too_large',
      'sent_then_returned',
    ],
    ['DSN 4.4.1 transient', dsn('4.4.1', 'try again later'), null, null],
    ['DSN 4.2.2 transient', dsn('4.2.2'), null, null],
  ]
  it.each(rows)('%s', (_name, input, kind, sent) => {
    const r = classifySendError(input)
    expect(r === null ? null : { kind: r.kind, sent: r.whatWasSent, by: r.retryable }).toEqual(
      kind === null ? null : { kind, sent, by: 'person' }
    )
  })
  it('has at least thirty rows', () => expect(rows.length).toBeGreaterThanOrEqual(30))
})

describe('delivery reports', () => {
  it('reads a multipart/report', () => {
    const d = parseDsn(
      'Content-Type: multipart/report; report-type=delivery-status',
      'Final-Recipient: rfc822; buyer@example.test\nAction: failed\nStatus: 5.1.1\nDiagnostic-Code: smtp; 550 5.1.1 user unknown\nX-Indus-Outbound: 01a2-out'
    )
    expect(d).toMatchObject({
      finalRecipient: 'buyer@example.test',
      status: '5.1.1',
      diagnosticCode: '550 5.1.1 user unknown',
      xIndusOutbound: '01a2-out',
    })
  })
  it('reads three plain-text bounce shapes', () => {
    expect(
      parseDsn('', "Your message to sales@example.test couldn't be delivered. 550 5.1.1").status
    ).toBe('5.1.1')
    expect(
      parseDsn('', 'Delivery to the following recipient failed permanently: 5.7.1 rejected').status
    ).toBe('5.7.1')
    expect(
      parseDsn('', 'The address buyer@example.test was not found. Remote server said 550 5.1.10')
        .finalRecipient
    ).toBe('buyer@example.test')
  })
})

describe('message size', () => {
  it('base64 grows attachments by a third; 31 MB of files is over Gmail’s 25 MB', () => {
    expect(estimateMimeBytes([{ bytes: 3000, encoded: 'base64' }])).toBeGreaterThan(4000)
    expect(tooLarge([{ bytes: 31 * 1024 * 1024, encoded: 'base64' }])).toBe(true)
    expect(tooLarge([{ bytes: 10 * 1024 * 1024, encoded: 'base64' }])).toBe(false)
    expect(GMAIL_MAX_MESSAGE_BYTES).toBe(26_214_400)
  })
})
