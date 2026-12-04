import { TransitionRefused, type ActivityEventDraft, type TransitionCheck } from './enquiry'
import type { OrderStage, SupplierPoStatus } from './labels'

/**
 * The supplier PO machine (S24-T06; 06-map-schema §9.7, 10-architecture §4.4). Pure: every write of
 * `supplier_po.status` asks `canSupplierPoTransition` first and records the `supplierPoTransition()` draft.
 *
 *   (bundle drafts it) → draft
 *   draft → awaiting_approval          the proposal card (#28 is locked: always a person)
 *   awaiting_approval → draft          rejected
 *   awaiting_approval → approved       the Owner approves (never the Assistant, never a Helper); number allocated
 *   approved → draft                   Undo inside the window (number released)
 *   approved → sent                    when held until the client's advance, only once the order left confirmed/advance
 *   sent → acknowledged                an acknowledgement matched (board 71)
 *   acknowledged → in_production → ready
 *   ready → inspected                  only if inspection is required
 *   ready | inspected → shipped        (inspected only when inspection is required)
 *   shipped → delivered → invoiced → closed
 *   draft … ready → cancelled          with a reason
 * An amendment issues a new document revision without changing the status.
 */

export interface SupplierPoContext {
  actor?: { kind: 'user' | 'assistant' | 'system'; role?: 'owner' | 'helper' }
  orderStage?: OrderStage
  holdUntilClientAdvance?: boolean
  inspectionRequired?: boolean
  numberAllocated?: boolean
  withinUndo?: boolean
  /** A matched acknowledgement document (board 71). */
  matchedDocument?: boolean
  reason?: string | null
}

type Guard = (c: SupplierPoContext) => string | null

interface Rule {
  from: readonly SupplierPoStatus[]
  to: SupplierPoStatus
  guard?: Guard
}

/** Statuses a PO may be cancelled from (before anything has shipped). */
export const SUPPLIER_PO_CANCELLABLE = [
  'draft',
  'awaiting_approval',
  'approved',
  'sent',
  'acknowledged',
  'in_production',
  'ready',
] as const satisfies readonly SupplierPoStatus[]

const HELD_STAGES: readonly OrderStage[] = ['confirmed', 'advance']

export const SUPPLIER_PO_RULES: readonly Rule[] = [
  { from: ['draft'], to: 'awaiting_approval' },
  { from: ['awaiting_approval'], to: 'draft' },
  {
    from: ['awaiting_approval'],
    to: 'approved',
    guard: (c) =>
      c.actor?.kind !== 'user'
        ? 'Only the Owner approves a supplier PO'
        : c.actor.role !== 'owner'
          ? 'Only the Owner approves a supplier PO'
          : c.numberAllocated === false
            ? 'The PO number was not allocated'
            : null,
  },
  {
    from: ['approved'],
    to: 'draft',
    guard: (c) => (c.withinUndo ? null : 'The undo window has closed'),
  },
  {
    from: ['approved'],
    to: 'sent',
    guard: (c) =>
      c.holdUntilClientAdvance && (!c.orderStage || HELD_STAGES.includes(c.orderStage))
        ? 'Held until the client’s advance is received'
        : null,
  },
  {
    from: ['sent'],
    to: 'acknowledged',
    guard: (c) => (c.matchedDocument ? null : 'Match the supplier’s acknowledgement first'),
  },
  { from: ['acknowledged'], to: 'in_production' },
  { from: ['in_production'], to: 'ready' },
  {
    from: ['ready'],
    to: 'inspected',
    guard: (c) => (c.inspectionRequired ? null : 'This PO needs no inspection'),
  },
  {
    from: ['ready'],
    to: 'shipped',
    guard: (c) => (c.inspectionRequired ? 'Inspect the goods first' : null),
  },
  { from: ['inspected'], to: 'shipped' },
  { from: ['shipped'], to: 'delivered' },
  { from: ['delivered'], to: 'invoiced' },
  { from: ['invoiced'], to: 'closed' },
  {
    from: SUPPLIER_PO_CANCELLABLE,
    to: 'cancelled',
    guard: (c) => (c.reason?.trim() ? null : 'Say why the PO is cancelled'),
  },
]

const BY_EDGE = new Map<string, Rule>()
for (const r of SUPPLIER_PO_RULES) for (const f of r.from) BY_EDGE.set(`${f}>${r.to}`, r)

export function supplierPoEdges(): ReadonlyArray<readonly [SupplierPoStatus, SupplierPoStatus]> {
  return [...BY_EDGE.keys()].map((k) => k.split('>') as [SupplierPoStatus, SupplierPoStatus])
}

export const SUPPLIER_PO_WORD: Record<SupplierPoStatus, string> = {
  draft: 'Draft',
  awaiting_approval: 'Asks you',
  approved: 'Approved',
  sent: 'Sent',
  acknowledged: 'Acknowledged',
  in_production: 'In production',
  ready: 'Ready',
  inspected: 'Inspected',
  shipped: 'Shipped',
  delivered: 'Delivered',
  invoiced: 'Invoiced',
  closed: 'Closed',
  cancelled: 'Cancelled',
}

export function canSupplierPoTransition(
  from: SupplierPoStatus,
  to: SupplierPoStatus,
  ctx: SupplierPoContext = {}
): TransitionCheck {
  if (from === to) return { ok: false, reason: `It is already ${SUPPLIER_PO_WORD[to]}` }
  const rule = BY_EDGE.get(`${from}>${to}`)
  if (!rule)
    return {
      ok: false,
      reason:
        to === 'cancelled'
          ? 'A PO cannot be cancelled once the goods have shipped'
          : `${SUPPLIER_PO_WORD[from]} cannot move to ${SUPPLIER_PO_WORD[to]}`,
    }
  const reason = rule.guard?.(ctx) ?? null
  return reason ? { ok: false, reason } : { ok: true }
}

export function supplierPoTransition(
  from: SupplierPoStatus,
  to: SupplierPoStatus,
  ctx: SupplierPoContext = {}
): ActivityEventDraft {
  const c = canSupplierPoTransition(from, to, ctx)
  if (!c.ok) throw new TransitionRefused(from, to, c.reason)
  return {
    kind: 'status',
    field: 'status',
    before: from,
    after: to,
    ...(ctx.reason ? { reason: ctx.reason } : {}),
  }
}
