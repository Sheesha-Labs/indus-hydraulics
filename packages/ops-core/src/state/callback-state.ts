import type { ActivityEventDraft, TransitionCheck } from './enquiry'
import { TransitionRefused } from './enquiry'

/**
 * The call-back machine (S19-T04, board 234; 06-map-schema §9 CallbackRequest).
 *
 *   new → calling                         "Call" (the tel: link)
 *   new | calling → called | no_answer    the outcome is logged
 *   no_answer → calling | called          try again
 *   no_answer → no_answer                 another missed try (noAnswerCount counts them)
 *   called → converted_lead               the call became a lead (needs the lead)
 *   called → converted_enquiry            the call became an enquiry (needs the enquiry)
 *   new → merged                          an RFQ from the same visitor minutes apart owns it
 *   new | calling | no_answer → spam
 *   new | calling | called | no_answer → closed
 *
 * converted_lead, converted_enquiry, merged, spam and closed are terminal.
 */
export const CALLBACK_STATUSES = [
  'new',
  'calling',
  'called',
  'no_answer',
  'converted_lead',
  'converted_enquiry',
  'merged',
  'spam',
  'closed',
] as const
export type CallbackStatusValue = (typeof CALLBACK_STATUSES)[number]

export const CALLBACK_STATUS_WORD = {
  new: 'Open',
  calling: 'Calling',
  called: 'Called',
  no_answer: 'No answer',
  converted_lead: 'Lead',
  converted_enquiry: 'Became enquiry',
  merged: 'Merged',
  spam: 'Spam',
  closed: 'Closed',
} as const satisfies Record<CallbackStatusValue, string>

/** Still waiting for a call: the queue's "Open" tab and the alerts. */
export const CALLBACK_OPEN: readonly CallbackStatusValue[] = ['new', 'calling', 'no_answer']

export const CALLBACK_OUTCOMES = ['spoke', 'no_answer', 'wrong_number', 'spam'] as const
export type CallbackOutcome = (typeof CALLBACK_OUTCOMES)[number]

export interface CallbackTransitionContext {
  leadId?: string | null
  enquiryId?: string | null
}

type Guard = (c: CallbackTransitionContext) => string | null

export const CALLBACK_RULES: ReadonlyArray<{
  from: readonly CallbackStatusValue[]
  to: CallbackStatusValue
  guard?: Guard
}> = [
  { from: ['new', 'no_answer'], to: 'calling' },
  { from: ['new', 'calling', 'no_answer'], to: 'called' },
  { from: ['new', 'calling', 'no_answer'], to: 'no_answer' },
  { from: ['called'], to: 'converted_lead', guard: (c) => (c.leadId ? null : 'Choose the lead') },
  {
    from: ['called'],
    to: 'converted_enquiry',
    guard: (c) => (c.enquiryId ? null : 'Choose the enquiry'),
  },
  {
    from: ['new'],
    to: 'merged',
    guard: (c) => (c.enquiryId ? null : 'Merged into which enquiry?'),
  },
  { from: ['new', 'calling', 'no_answer'], to: 'spam' },
  { from: ['new', 'calling', 'called', 'no_answer'], to: 'closed' },
]

const BY_EDGE = new Map<string, Guard | undefined>()
for (const r of CALLBACK_RULES) for (const f of r.from) BY_EDGE.set(`${f}>${r.to}`, r.guard)

export function callbackEdges(): ReadonlyArray<
  readonly [CallbackStatusValue, CallbackStatusValue]
> {
  return [...BY_EDGE.keys()].map((k) => k.split('>') as [CallbackStatusValue, CallbackStatusValue])
}

const TERMINAL: readonly CallbackStatusValue[] = [
  'converted_lead',
  'converted_enquiry',
  'merged',
  'spam',
  'closed',
]

export function canTransitionCallback(
  from: CallbackStatusValue,
  to: CallbackStatusValue,
  ctx: CallbackTransitionContext = {}
): TransitionCheck {
  if (TERMINAL.includes(from))
    return {
      ok: false,
      reason: `This call-back is ${CALLBACK_STATUS_WORD[from].toLowerCase()} already`,
    }
  if (!BY_EDGE.has(`${from}>${to}`))
    return from === to
      ? { ok: false, reason: `It is already ${CALLBACK_STATUS_WORD[to]}` }
      : {
          ok: false,
          reason: `${CALLBACK_STATUS_WORD[from]} cannot move to ${CALLBACK_STATUS_WORD[to]}`,
        }
  const reason = BY_EDGE.get(`${from}>${to}`)?.(ctx) ?? null
  return reason ? { ok: false, reason } : { ok: true }
}

export function transitionCallback(
  from: CallbackStatusValue,
  to: CallbackStatusValue,
  ctx: CallbackTransitionContext = {}
): ActivityEventDraft {
  const c = canTransitionCallback(from, to, ctx)
  if (!c.ok) throw new TransitionRefused(from, to, c.reason)
  return { kind: 'status', field: 'status', before: from, after: to }
}

/** The status an outcome moves an open call-back to. */
export function statusForOutcome(o: CallbackOutcome): CallbackStatusValue {
  return o === 'spoke'
    ? 'called'
    : o === 'spam'
      ? 'spam'
      : o === 'wrong_number'
        ? 'closed'
        : 'no_answer'
}
