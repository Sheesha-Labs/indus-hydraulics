import { TransitionRefused, type ActivityEventDraft, type TransitionCheck } from './enquiry'

/**
 * The order exception machine (S28-T01). Pure.
 *   open → decided                a person chose an option (its effects stored)
 *   decided → open                the decision undone inside its window
 *   decided → resolved            what the decision set in motion is done
 *   open → resolved               nothing to decide (e.g. a collection recorded)
 *   open | decided → cancelled    with a reason
 */
export const ORDER_EXCEPTION_STATUSES = ['open', 'decided', 'resolved', 'cancelled'] as const
export type OrderExceptionStatus = (typeof ORDER_EXCEPTION_STATUSES)[number]

export interface OrderExceptionContext {
  withinUndo?: boolean
  reason?: string | null
}

const RULES: ReadonlyArray<{
  from: readonly OrderExceptionStatus[]
  to: OrderExceptionStatus
  guard?: (c: OrderExceptionContext) => string | null
}> = [
  { from: ['open'], to: 'decided' },
  {
    from: ['decided'],
    to: 'open',
    guard: (c) => (c.withinUndo ? null : 'The decision can no longer be undone'),
  },
  { from: ['decided', 'open'], to: 'resolved' },
  {
    from: ['open', 'decided'],
    to: 'cancelled',
    guard: (c) => (c.reason?.trim() ? null : 'Say why it is cancelled'),
  },
]
const BY = new Map<string, (typeof RULES)[number]>()
for (const r of RULES) for (const f of r.from) BY.set(`${f}>${r.to}`, r)

export function orderExceptionEdges(): ReadonlyArray<
  readonly [OrderExceptionStatus, OrderExceptionStatus]
> {
  return [...BY.keys()].map((k) => k.split('>') as [OrderExceptionStatus, OrderExceptionStatus])
}

export function canOrderExceptionTransition(
  from: OrderExceptionStatus,
  to: OrderExceptionStatus,
  ctx: OrderExceptionContext = {}
): TransitionCheck {
  if (from === to) return { ok: false, reason: `It is already ${to}` }
  const r = BY.get(`${from}>${to}`)
  if (!r) return { ok: false, reason: `${from} cannot move to ${to}` }
  const reason = r.guard?.(ctx) ?? null
  return reason ? { ok: false, reason } : { ok: true }
}

export function orderExceptionTransition(
  from: OrderExceptionStatus,
  to: OrderExceptionStatus,
  ctx: OrderExceptionContext = {}
): ActivityEventDraft {
  const c = canOrderExceptionTransition(from, to, ctx)
  if (!c.ok) throw new TransitionRefused(from, to, c.reason)
  return {
    kind: 'status',
    field: 'status',
    before: from,
    after: to,
    ...(ctx.reason ? { reason: ctx.reason } : {}),
  }
}
