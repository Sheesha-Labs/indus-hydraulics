import type { ActivityEventDraft, TransitionCheck } from './enquiry'
import { TransitionRefused } from './enquiry'

/**
 * The supplier RFQ machine (S12-T02, 06-map-schema §9.12 RfqStatus). One RFQ per trade group, one ref.
 *
 *   reserved → draft → awaiting_approval → scheduled → sent → closed
 *   awaiting_approval → draft             edited or rejected: back to drafting
 *   scheduled → awaiting_approval         undo within the window: the proposal comes back as it was
 *   reserved | draft | awaiting_approval | scheduled → released   nothing left the building: the ref is given back
 *   sent → withdrawn                      the RFQ is called off after it went out (S14)
 *
 * released, withdrawn and closed are terminal.
 */
export const RFQ_STATUSES = [
  'reserved',
  'draft',
  'awaiting_approval',
  'scheduled',
  'sent',
  'closed',
  'withdrawn',
  'released',
] as const
export type RfqStatusValue = (typeof RFQ_STATUSES)[number]

export const RFQ_STATUS_WORD = {
  reserved: 'Reserved',
  draft: 'Draft',
  awaiting_approval: 'Waiting approval',
  scheduled: 'Scheduled',
  sent: 'Sent',
  closed: 'Closed',
  withdrawn: 'Withdrawn',
  released: 'Released',
} as const satisfies Record<RfqStatusValue, string>

export const RFQ_TERMINAL: ReadonlySet<RfqStatusValue> = new Set([
  'closed',
  'withdrawn',
  'released',
])
/** Before anything left: the ref may still be released. */
export const RFQ_UNSENT: ReadonlySet<RfqStatusValue> = new Set([
  'reserved',
  'draft',
  'awaiting_approval',
  'scheduled',
])

const EDGES: ReadonlyArray<readonly [RfqStatusValue, RfqStatusValue]> = [
  ['reserved', 'draft'],
  ['draft', 'awaiting_approval'],
  ['awaiting_approval', 'draft'],
  ['awaiting_approval', 'scheduled'],
  ['scheduled', 'awaiting_approval'],
  ['scheduled', 'sent'],
  ['sent', 'closed'],
  ['sent', 'withdrawn'],
  ['reserved', 'released'],
  ['draft', 'released'],
  ['awaiting_approval', 'released'],
  ['scheduled', 'released'],
]
const EDGE_SET = new Set(EDGES.map(([a, b]) => `${a}>${b}`))

export function supplierRfqEdges(): ReadonlyArray<readonly [RfqStatusValue, RfqStatusValue]> {
  return EDGES
}

export function canTransitionRfq(from: RfqStatusValue, to: RfqStatusValue): TransitionCheck {
  if (RFQ_TERMINAL.has(from))
    return { ok: false, reason: `This RFQ is ${RFQ_STATUS_WORD[from].toLowerCase()}` }
  if (from === to) return { ok: false, reason: `It is already ${RFQ_STATUS_WORD[to]}` }
  if (!EDGE_SET.has(`${from}>${to}`)) {
    if (to === 'released')
      return { ok: false, reason: 'It has been sent; its ref cannot be given back' }
    return { ok: false, reason: `${RFQ_STATUS_WORD[from]} cannot move to ${RFQ_STATUS_WORD[to]}` }
  }
  return { ok: true }
}

export function transitionRfq(from: RfqStatusValue, to: RfqStatusValue): ActivityEventDraft {
  const c = canTransitionRfq(from, to)
  if (!c.ok) throw new TransitionRefused(from, to, c.reason)
  return { kind: 'status', field: 'status', before: from, after: to }
}
