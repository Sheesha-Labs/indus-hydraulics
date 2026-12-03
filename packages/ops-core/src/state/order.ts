import { ORDER_STAGE_WORD, type OrderStage } from './labels'
import { TransitionRefused, type ActivityEventDraft, type TransitionCheck } from './enquiry'

/**
 * The order stage machine (S22-T06; 10-architecture §5.2, 06-map-schema §9). Pure: every write of `order.stage` asks
 * `canOrderTransition` first and records the `orderTransition()` draft as one activity event.
 *
 *   (PO check creates it) → confirmed
 *   confirmed → advance                 an advance is due
 *   confirmed → production              no advance
 *   advance → production                advance received
 *   production → inspection             the order needs inspection
 *   inspection → production             a failed inspection goes back to the supplier
 *   inspection → freight                passed
 *   production → freight                no inspection
 *   freight → shipped
 *   production | inspection → delivered only for an ex-Dubai collection (board 195)
 *   shipped → delivered → invoiced → paid → closed
 *   confirmed | advance | production | inspection | freight → cancelled   before anything ships
 */
export type { OrderStage }

export interface OrderTransitionContext {
  hasAdvance?: boolean
  needsInspection?: boolean
  /** Ex-Dubai collection: the client collects, so there is no freight or shipment. */
  isCollection?: boolean
  /** Every line has shipped (a part-shipment stays in freight until the last one goes). */
  allShipped?: boolean
  /** S26: every open shipment delivered (any delivered status, with its POD). */
  allDelivered?: boolean
  /** S26: a tax invoice sent for every delivered shipment. */
  allInvoiced?: boolean
  /** S26: every client invoice paid. */
  allPaid?: boolean
  /** S26: the order's profit is final (board 73). */
  profitFinal?: boolean
}

type Guard = (ctx: OrderTransitionContext) => string | null

interface OrderRule {
  from: readonly OrderStage[]
  to: OrderStage
  guard?: Guard
}

/** Stages before anything ships: the order can still be cancelled. */
export const ORDER_CANCELLABLE_STAGES = [
  'confirmed',
  'advance',
  'production',
  'inspection',
  'freight',
] as const satisfies readonly OrderStage[]

/** The rules as data, one per row above. Exported for the coverage test. */
export const ORDER_RULES: readonly OrderRule[] = [
  {
    from: ['confirmed'],
    to: 'advance',
    guard: (c) => (c.hasAdvance ? null : 'This order has no advance'),
  },
  {
    from: ['confirmed'],
    to: 'production',
    guard: (c) => (c.hasAdvance ? 'Receive the advance first' : null),
  },
  { from: ['advance'], to: 'production' },
  {
    from: ['production'],
    to: 'inspection',
    guard: (c) => (c.needsInspection ? null : 'This order needs no inspection'),
  },
  { from: ['inspection'], to: 'production' },
  {
    from: ['inspection'],
    to: 'freight',
    guard: (c) => (c.isCollection ? 'A collection has no freight' : null),
  },
  {
    from: ['production'],
    to: 'freight',
    guard: (c) =>
      c.isCollection
        ? 'A collection has no freight'
        : c.needsInspection
          ? 'Inspect the goods first'
          : null,
  },
  {
    from: ['freight'],
    to: 'shipped',
    guard: (c) => (c.allShipped === false ? 'Some lines have not shipped yet' : null),
  },
  {
    from: ['production', 'inspection'],
    to: 'delivered',
    guard: (c) => (c.isCollection ? null : 'Ship it first'),
  },
  {
    from: ['shipped'],
    to: 'delivered',
    guard: (c) =>
      c.allDelivered === false ? 'A shipment is not delivered with a signed copy yet' : null,
  },
  {
    from: ['delivered'],
    to: 'invoiced',
    guard: (c) => (c.allInvoiced === false ? 'A delivered shipment has no tax invoice sent' : null),
  },
  {
    from: ['invoiced'],
    to: 'paid',
    guard: (c) => (c.allPaid === false ? 'A client invoice is still unpaid' : null),
  },
  {
    from: ['paid'],
    to: 'closed',
    guard: (c) => (c.profitFinal === false ? 'Finalise the order profit first' : null),
  },
  { from: ORDER_CANCELLABLE_STAGES, to: 'cancelled' },
]

const BY_EDGE = new Map<string, OrderRule>()
for (const r of ORDER_RULES) for (const f of r.from) BY_EDGE.set(`${f}>${r.to}`, r)

/** The edges the table allows (guards aside). */
export function orderEdges(): ReadonlyArray<readonly [OrderStage, OrderStage]> {
  return [...BY_EDGE.keys()].map((k) => k.split('>') as [OrderStage, OrderStage])
}

const word = (s: OrderStage) => ORDER_STAGE_WORD[s]

export function canOrderTransition(
  from: OrderStage,
  to: OrderStage,
  ctx: OrderTransitionContext = {}
): TransitionCheck {
  if (from === to) return { ok: false, reason: `It is already ${word(to)}` }
  const rule = BY_EDGE.get(`${from}>${to}`)
  if (!rule) {
    if (to === 'cancelled')
      return { ok: false, reason: 'An order cannot be cancelled once it has shipped' }
    return { ok: false, reason: `${word(from)} cannot move to ${word(to)}` }
  }
  const reason = rule.guard?.(ctx) ?? null
  return reason ? { ok: false, reason } : { ok: true }
}

/** The activity-event draft for an allowed move; throws `TransitionRefused` when the machine refuses. */
export function orderTransition(
  from: OrderStage,
  to: OrderStage,
  ctx: OrderTransitionContext = {},
  reason?: string
): ActivityEventDraft {
  const c = canOrderTransition(from, to, ctx)
  if (!c.ok) throw new TransitionRefused(from, to, c.reason)
  return { kind: 'status', field: 'stage', before: from, after: to, ...(reason ? { reason } : {}) }
}

// ── S26: the stage of a shipped order follows its least advanced open shipment (§5.2) ──────────────────

export interface StageShipment {
  id: string
  status: string
  podDocumentId: string | null
}
export interface StageInvoice {
  kind: string
  status: string
  /** null = invoiced for the whole order. */
  shipmentId: string | null
}

const IN_TRANSIT = ['collected', 'in_transit', 'arrived', 'customs_cleared', 'out_for_delivery']
const DELIVERED = ['delivered', 'delivered_with_remarks', 'partially_delivered']
const SENT_INVOICE = ['sent', 'part_paid', 'short_paid', 'paid', 'disputed', 'overdue']
const RANK: readonly OrderStage[] = ['freight', 'shipped', 'delivered', 'invoiced', 'paid']

/**
 * The order stage implied by its shipments and invoices: each open shipment (cancelled ignored) is freight (planned,
 * booked, ready), shipped (collected and on its way), delivered (with its POD), invoiced (a tax invoice sent for it or
 * for the whole order) or paid (every such invoice paid); the order is at the least advanced. Null with no open
 * shipment. A balance shipment from a partial delivery is a new open shipment, so it holds the order back.
 */
export function orderStageFromShipments(i: {
  shipments: readonly StageShipment[]
  invoices: readonly StageInvoice[]
}): OrderStage | null {
  const open = i.shipments.filter((s) => s.status !== 'cancelled')
  if (!open.length) return null
  const taxes = i.invoices.filter((v) => v.kind === 'tax_invoice' && v.status !== 'void')
  const level = (s: StageShipment): OrderStage => {
    if (!DELIVERED.includes(s.status) || !s.podDocumentId)
      return IN_TRANSIT.includes(s.status) || DELIVERED.includes(s.status) ? 'shipped' : 'freight'
    const mine = taxes.filter((v) => v.shipmentId === s.id || v.shipmentId === null)
    if (!mine.some((v) => SENT_INVOICE.includes(v.status))) return 'delivered'
    return mine.every((v) => v.status === 'paid') ? 'paid' : 'invoiced'
  }
  return open.map(level).reduce((low, s) => (RANK.indexOf(s) < RANK.indexOf(low) ? s : low))
}
