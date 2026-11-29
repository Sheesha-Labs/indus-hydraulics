import { describe, expect, it } from 'vitest'
import {
  canTransitionRecipient,
  isChaseable,
  RECIPIENT_TERMINAL,
  RECIPIENT_WORD,
  recipientEdges,
  transitionRecipient,
  type RecipientStatusValue,
} from './recipient-state'
import { RECIPIENT_STATUSES } from './labels'

/** S12-T07 · the recipient machine against 06-map-schema §9.3: every one of the 13 × 13 pairs. */
const ALLOWED: Record<string, RecipientStatusValue[]> = {
  draft: ['awaiting_approval', 'scheduled', 'withdrawn'],
  awaiting_approval: ['draft', 'scheduled', 'withdrawn'],
  scheduled: ['draft', 'sent', 'bounced', 'withdrawn'],
  sent: [
    'bounced',
    'opened',
    'auto_reply',
    'replied_question',
    'partial_quote',
    'quoted',
    'regretted',
    'no_reply',
    'withdrawn',
  ],
  opened: [
    'auto_reply',
    'replied_question',
    'partial_quote',
    'quoted',
    'regretted',
    'no_reply',
    'withdrawn',
  ],
  auto_reply: [
    'sent',
    'replied_question',
    'partial_quote',
    'quoted',
    'regretted',
    'no_reply',
    'withdrawn',
  ],
  bounced: ['scheduled', 'withdrawn'],
  replied_question: ['sent', 'partial_quote', 'quoted', 'regretted', 'withdrawn'],
  partial_quote: ['quoted', 'withdrawn'],
  quoted: [],
  regretted: [],
  no_reply: ['replied_question', 'partial_quote', 'quoted', 'regretted', 'withdrawn'],
  withdrawn: [],
}

/** Every guard satisfied, so only the table decides. */
const OPEN = {
  identifierPassed: true,
  mailboxLive: true,
  approvedResend: true,
  openedTracking: true,
  replyByPassed: true,
}

describe('recipient machine: every pair', () => {
  const pairs = RECIPIENT_STATUSES.flatMap((a) => RECIPIENT_STATUSES.map((b) => [a, b] as const))
  it('has 169 pairs and the table has exactly the allowed edges', () => {
    expect(pairs).toHaveLength(169)
    const edges = new Set(recipientEdges().map(([a, b]) => `${a}>${b}`))
    const want = new Set(Object.entries(ALLOWED).flatMap(([a, bs]) => bs.map((b) => `${a}>${b}`)))
    expect(edges).toEqual(want)
  })
  it.each(pairs)('%s → %s', (from, to) => {
    const ok = ALLOWED[from]!.includes(to)
    expect(canTransitionRecipient(from, to, OPEN).ok).toBe(ok)
    if (ok)
      expect(transitionRecipient(from, to, OPEN)).toEqual({
        kind: 'status',
        field: 'status',
        before: from,
        after: to,
      })
    else expect(() => transitionRecipient(from, to, OPEN)).toThrow()
  })
})

describe('guards, both ways', () => {
  it.each<[RecipientStatusValue, RecipientStatusValue, object, string]>([
    [
      'draft',
      'scheduled',
      { identifierPassed: false },
      'The identifier check has not passed for this email',
    ],
    [
      'draft',
      'scheduled',
      { identifierPassed: true, overCap: true },
      'The mailbox is over its daily limit; it goes after the reset',
    ],
    ['scheduled', 'sent', { mailboxLive: false }, 'The mailbox is not live'],
    ['bounced', 'scheduled', {}, 'A resend to another address needs a person’s approval'],
    ['sent', 'opened', { openedTracking: false }, 'Opened tracking is off'],
    ['sent', 'no_reply', {}, 'The reply-by date has not passed'],
    ['sent', 'sent', OPEN, 'It is already Sent'],
    ['quoted', 'sent', OPEN, 'Quoted cannot move to Sent'],
  ])('%s → %s refused: %s', (from, to, ctx, reason) => {
    expect(canTransitionRecipient(from, to, ctx)).toEqual({ ok: false, reason })
  })
  it('passes with the guard met; no context means guards refuse', () => {
    expect(canTransitionRecipient('draft', 'scheduled', { identifierPassed: true }).ok).toBe(true)
    expect(canTransitionRecipient('draft', 'scheduled').ok).toBe(false)
    expect(canTransitionRecipient('draft', 'awaiting_approval').ok).toBe(true)
  })
})

describe('terminal and chaseable', () => {
  it('quoted, regretted and withdrawn are terminal; chasing is for sent, opened, auto-reply and no reply', () => {
    expect([...RECIPIENT_TERMINAL].sort()).toEqual(['quoted', 'regretted', 'withdrawn'])
    expect(RECIPIENT_STATUSES.filter(isChaseable)).toEqual([
      'sent',
      'opened',
      'auto_reply',
      'no_reply',
    ])
    expect(RECIPIENT_WORD.replied_question).toBe('Replied: question')
  })
})
