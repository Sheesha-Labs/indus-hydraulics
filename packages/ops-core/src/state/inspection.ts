import { TransitionRefused, type ActivityEventDraft, type TransitionCheck } from './enquiry'

/**
 * The inspection machine (S25-T02; 10-architecture §4.4). Pure: every write of `inspection.status` asks
 * `canInspectionTransition` first and records the `inspectionTransition()` draft.
 *
 *   planned → booked                       a date and an inspector are fixed
 *   booked → in_progress                   the first ITP result or document check is recorded
 *   in_progress → passed | hold | failed
 *   hold → in_progress                     a reissued certificate is being checked
 *   passed → released                      every hold point passed and every required document checked ok
 *   passed | hold → released_with_exception   the Owner alone, with a reason (also a database trigger)
 *   planned … passed → cancelled           with a reason
 * A failed inspection is not reopened: the re-inspection is a new row with `reinspectionOfId` (S28, board 196).
 */

export const INSPECTION_STATUSES = [
  'planned',
  'booked',
  'in_progress',
  'hold',
  'failed',
  'passed',
  'released',
  'released_with_exception',
  'cancelled',
] as const
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number]

export const INSPECTION_WORD: Record<InspectionStatus, string> = {
  planned: 'Planned',
  booked: 'Booked',
  in_progress: 'In progress',
  hold: 'Hold',
  failed: 'Failed',
  passed: 'Passed',
  released: 'Released',
  released_with_exception: 'Released with exception',
  cancelled: 'Cancelled',
}

export interface InspectionContext {
  actor?: { kind: 'user' | 'assistant' | 'system'; role?: 'owner' | 'helper' }
  /** Every hold point on the ITP passed (or a person marked it not applicable). */
  holdPointsPassed?: boolean
  /** Every required document check is ok (or a person marked it not applicable). */
  documentsOk?: boolean
  reason?: string | null
}

type Guard = (c: InspectionContext) => string | null

interface Rule {
  from: readonly InspectionStatus[]
  to: InspectionStatus
  guard?: Guard
}

export const INSPECTION_CANCELLABLE = [
  'planned',
  'booked',
  'in_progress',
  'hold',
  'failed',
  'passed',
] as const satisfies readonly InspectionStatus[]

export const INSPECTION_RULES: readonly Rule[] = [
  { from: ['planned'], to: 'booked' },
  { from: ['booked'], to: 'in_progress' },
  { from: ['in_progress'], to: 'passed' },
  { from: ['in_progress'], to: 'hold' },
  { from: ['in_progress'], to: 'failed' },
  { from: ['hold'], to: 'in_progress' },
  {
    from: ['passed'],
    to: 'released',
    guard: (c) =>
      !c.holdPointsPassed
        ? 'Every hold point must pass first'
        : !c.documentsOk
          ? 'Every required certificate must check ok first'
          : null,
  },
  {
    from: ['passed', 'hold'],
    to: 'released_with_exception',
    guard: (c) =>
      c.actor?.kind !== 'user' || c.actor.role !== 'owner'
        ? 'Only the Owner releases with an exception'
        : c.reason?.trim()
          ? null
          : 'Say why the goods go with an exception',
  },
  {
    from: INSPECTION_CANCELLABLE,
    to: 'cancelled',
    guard: (c) => (c.reason?.trim() ? null : 'Say why the inspection is cancelled'),
  },
]

const BY_EDGE = new Map<string, Rule>()
for (const r of INSPECTION_RULES) for (const f of r.from) BY_EDGE.set(`${f}>${r.to}`, r)

export function inspectionEdges(): ReadonlyArray<readonly [InspectionStatus, InspectionStatus]> {
  return [...BY_EDGE.keys()].map((k) => k.split('>') as [InspectionStatus, InspectionStatus])
}

/** Statuses after which the goods may leave. */
export const INSPECTION_RELEASED: readonly InspectionStatus[] = [
  'released',
  'released_with_exception',
]

export function canInspectionTransition(
  from: InspectionStatus,
  to: InspectionStatus,
  ctx: InspectionContext = {}
): TransitionCheck {
  if (from === to) return { ok: false, reason: `It is already ${INSPECTION_WORD[to]}` }
  const rule = BY_EDGE.get(`${from}>${to}`)
  if (!rule)
    return {
      ok: false,
      reason:
        to === 'cancelled'
          ? 'A released inspection cannot be cancelled'
          : `${INSPECTION_WORD[from]} cannot move to ${INSPECTION_WORD[to]}`,
    }
  const reason = rule.guard?.(ctx) ?? null
  return reason ? { ok: false, reason } : { ok: true }
}

export function inspectionTransition(
  from: InspectionStatus,
  to: InspectionStatus,
  ctx: InspectionContext = {}
): ActivityEventDraft {
  const c = canInspectionTransition(from, to, ctx)
  if (!c.ok) throw new TransitionRefused(from, to, c.reason)
  return {
    kind: 'status',
    field: 'status',
    before: from,
    after: to,
    ...(ctx.reason ? { reason: ctx.reason } : {}),
  }
}
