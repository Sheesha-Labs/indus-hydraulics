import type { ActivityEventDraft, TransitionCheck } from './enquiry'
import { TransitionRefused } from './enquiry'

/**
 * The tender machine (S32-T01; architecture §4.4, board 177).
 *
 *   preparing → submitted                      the submission is recorded (portal, email or by hand)
 *   preparing → missed                         closing passed without a submission
 *   submitted → under_evaluation               the buyer is evaluating
 *   submitted | under_evaluation → clarification_requested
 *   clarification_requested → under_evaluation the clarification was answered
 *   submitted | under_evaluation | clarification_requested → awarded | not_awarded
 *   preparing | submitted | under_evaluation | clarification_requested → withdrawn
 *
 * awarded, not_awarded, withdrawn and missed are final. (decision) An award can be recorded straight from
 * submitted or a clarification: buyers often announce it without an evaluation step Indus sees.
 */
export const TENDER_STATUSES = [
  'preparing',
  'submitted',
  'under_evaluation',
  'clarification_requested',
  'awarded',
  'not_awarded',
  'withdrawn',
  'missed',
] as const
export type TenderStatusValue = (typeof TENDER_STATUSES)[number]

export const TENDER_STATUS_WORD = {
  preparing: 'Preparing',
  submitted: 'Submitted',
  under_evaluation: 'Under evaluation',
  clarification_requested: 'Clarification requested',
  awarded: 'Awarded',
  not_awarded: 'Not awarded',
  withdrawn: 'Withdrawn',
  missed: 'Missed',
} as const satisfies Record<TenderStatusValue, string>

export const TENDER_FINAL: readonly TenderStatusValue[] = [
  'awarded',
  'not_awarded',
  'withdrawn',
  'missed',
]

export interface TenderTransitionContext {
  /** The closing time has passed (missed needs it). */
  closingPassed?: boolean
  /** A withdrawal says why. */
  reason?: string | null
}

type Guard = (c: TenderTransitionContext) => string | null

const OPEN_AFTER_SUBMIT: readonly TenderStatusValue[] = [
  'submitted',
  'under_evaluation',
  'clarification_requested',
]

export const TENDER_RULES: ReadonlyArray<{
  from: readonly TenderStatusValue[]
  to: TenderStatusValue
  guard?: Guard
}> = [
  { from: ['preparing'], to: 'submitted' },
  {
    from: ['preparing'],
    to: 'missed',
    guard: (c) => (c.closingPassed ? null : 'The closing time has not passed yet'),
  },
  { from: ['submitted', 'clarification_requested'], to: 'under_evaluation' },
  { from: ['submitted', 'under_evaluation'], to: 'clarification_requested' },
  { from: OPEN_AFTER_SUBMIT, to: 'awarded' },
  { from: OPEN_AFTER_SUBMIT, to: 'not_awarded' },
  {
    from: ['preparing', ...OPEN_AFTER_SUBMIT],
    to: 'withdrawn',
    guard: (c) =>
      c.reason && c.reason.trim().length > 0 ? null : 'Say why the tender is withdrawn',
  },
]

const BY_EDGE = new Map<string, Guard | undefined>()
for (const r of TENDER_RULES) for (const f of r.from) BY_EDGE.set(`${f}>${r.to}`, r.guard)

export function tenderEdges(): ReadonlyArray<readonly [TenderStatusValue, TenderStatusValue]> {
  return [...BY_EDGE.keys()].map((k) => k.split('>') as [TenderStatusValue, TenderStatusValue])
}

export function canTransitionTender(
  from: TenderStatusValue,
  to: TenderStatusValue,
  ctx: TenderTransitionContext = {}
): TransitionCheck {
  if (TENDER_FINAL.includes(from))
    return { ok: false, reason: `This tender is ${TENDER_STATUS_WORD[from].toLowerCase()} already` }
  if (!BY_EDGE.has(`${from}>${to}`))
    return from === to
      ? { ok: false, reason: `It is already ${TENDER_STATUS_WORD[to]}` }
      : {
          ok: false,
          reason: `${TENDER_STATUS_WORD[from]} cannot move to ${TENDER_STATUS_WORD[to]}`,
        }
  const reason = BY_EDGE.get(`${from}>${to}`)?.(ctx) ?? null
  return reason ? { ok: false, reason } : { ok: true }
}

export function transitionTender(
  from: TenderStatusValue,
  to: TenderStatusValue,
  ctx: TenderTransitionContext = {}
): ActivityEventDraft {
  const c = canTransitionTender(from, to, ctx)
  if (!c.ok) throw new TransitionRefused(from, to, c.reason)
  return {
    kind: 'status',
    field: 'status',
    before: from,
    after: to,
    ...(ctx.reason ? { reason: ctx.reason } : {}),
  }
}
