import type { ActivityEventDraft, TransitionCheck } from './enquiry'
import { TransitionRefused } from './enquiry'
import { RECIPIENT_STATUSES, RECIPIENT_STATUS_WORD, type RecipientStatus } from './labels'

/**
 * The supplier RFQ recipient machine (S12-T07; 06-map-schema §9.3, exactly). One row per supplier on an RFQ. S12
 * drives create → draft → awaiting_approval → scheduled → sent (and undo); S14 (chasing, questions) and S15
 * (capture) drive the rest. server/sourcing/recipient-transition.ts is the only writer of the status.
 *
 * quoted, regretted and withdrawn are terminal for chasing; withdrawn also leaves the supplier's statistics.
 */
export type RecipientStatusValue = RecipientStatus
/** Board 137 "Every status" (labels.ts holds the words, shared with the status vocabulary). */
export const RECIPIENT_WORD = RECIPIENT_STATUS_WORD

export const RECIPIENT_TERMINAL: ReadonlySet<RecipientStatusValue> = new Set([
  'quoted',
  'regretted',
  'withdrawn',
])

export function isChaseable(s: RecipientStatusValue): boolean {
  return s === 'sent' || s === 'opened' || s === 'auto_reply' || s === 'no_reply'
}

export interface RecipientTransitionContext {
  identifierPassed?: boolean
  overCap?: boolean
  mailboxLive?: boolean
  approvedResend?: boolean
  openedTracking?: boolean
  replyByPassed?: boolean
}

type Guard = (c: RecipientTransitionContext) => string | null

const RULES: ReadonlyArray<{
  from: readonly RecipientStatusValue[]
  to: RecipientStatusValue
  guard?: Guard
}> = [
  { from: ['draft'], to: 'awaiting_approval' },
  { from: ['awaiting_approval'], to: 'draft' },
  {
    from: ['draft', 'awaiting_approval'],
    to: 'scheduled',
    guard: (c) =>
      c.identifierPassed !== true
        ? 'The identifier check has not passed for this email'
        : c.overCap
          ? 'The mailbox is over its daily limit; it goes after the reset'
          : null,
  },
  { from: ['scheduled'], to: 'draft' },
  {
    from: ['scheduled'],
    to: 'sent',
    guard: (c) => (c.mailboxLive === true ? null : 'The mailbox is not live'),
  },
  { from: ['scheduled', 'sent'], to: 'bounced' },
  {
    from: ['bounced'],
    to: 'scheduled',
    guard: (c) =>
      c.approvedResend ? null : 'A resend to another address needs a person’s approval',
  },
  {
    from: ['sent'],
    to: 'opened',
    guard: (c) => (c.openedTracking ? null : 'Opened tracking is off'),
  },
  { from: ['sent', 'opened'], to: 'auto_reply' },
  { from: ['auto_reply'], to: 'sent' },
  { from: ['sent', 'opened', 'auto_reply', 'no_reply'], to: 'replied_question' },
  { from: ['replied_question'], to: 'sent' },
  { from: ['sent', 'opened', 'auto_reply', 'replied_question', 'no_reply'], to: 'partial_quote' },
  { from: ['sent', 'opened', 'auto_reply', 'replied_question', 'no_reply'], to: 'quoted' },
  { from: ['sent', 'opened', 'auto_reply', 'replied_question', 'no_reply'], to: 'regretted' },
  { from: ['partial_quote'], to: 'quoted' },
  {
    from: ['sent', 'opened', 'auto_reply'],
    to: 'no_reply',
    guard: (c) => (c.replyByPassed ? null : 'The reply-by date has not passed'),
  },
  {
    from: RECIPIENT_STATUSES.filter((s) => !RECIPIENT_TERMINAL.has(s)),
    to: 'withdrawn',
  },
]

const BY_EDGE = new Map<string, Guard | undefined>()
for (const r of RULES) for (const f of r.from) BY_EDGE.set(`${f}>${r.to}`, r.guard)

export function recipientEdges(): ReadonlyArray<
  readonly [RecipientStatusValue, RecipientStatusValue]
> {
  return [...BY_EDGE.keys()].map(
    (k) => k.split('>') as [RecipientStatusValue, RecipientStatusValue]
  )
}

export function canTransitionRecipient(
  from: RecipientStatusValue,
  to: RecipientStatusValue,
  ctx: RecipientTransitionContext = {}
): TransitionCheck {
  if (!BY_EDGE.has(`${from}>${to}`))
    return from === to
      ? { ok: false, reason: `It is already ${RECIPIENT_WORD[to]}` }
      : { ok: false, reason: `${RECIPIENT_WORD[from]} cannot move to ${RECIPIENT_WORD[to]}` }
  const reason = BY_EDGE.get(`${from}>${to}`)?.(ctx) ?? null
  return reason ? { ok: false, reason } : { ok: true }
}

export function transitionRecipient(
  from: RecipientStatusValue,
  to: RecipientStatusValue,
  ctx: RecipientTransitionContext = {}
): ActivityEventDraft {
  const c = canTransitionRecipient(from, to, ctx)
  if (!c.ok) throw new TransitionRefused(from, to, c.reason)
  return { kind: 'status', field: 'status', before: from, after: to }
}
