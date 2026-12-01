import type { RecipientStatus } from '../state/labels'

/**
 * RFQ changes after sending (S14-T03, board 139). A client change — a quantity, an added line, a dropped line, a
 * spec update — reaches only the suppliers it affects, in their own threads, with a clear delta. Pure.
 *
 *   touches       an RFQ is touched by a change to one of its lines, or by a line added in its trade group
 *   affected      every active recipient of a touched RFQ that was asked that line (an added line: every active
 *                 recipient); never one withdrawn, regretted, bounced, removed or not yet sent
 *   reason        "Quoted line 2 · revise and add" / "Asked line 2 · not yet quoted" / "Asked to quote line 12 (new)",
 *                 in the enquiry's line numbers (Indus-facing; the supplier's email uses their RFQ positions)
 *   deferred      a recipient away until a later date gets it when back (the message waits for that date)
 *   leavesEmpty   every line of the RFQ dropped: the RFQ is withdrawn instead (S14-T04)
 *   untouched     RFQs of the enquiry no change reaches: listed, and they get nothing
 * Reply-by is unchanged by a change.
 */
export type LineChangeKind = 'add_lines' | 'change_quantity' | 'drop_lines' | 'spec_update'

export interface LineChange {
  lineId: string
  lineNo: number
  kind: LineChangeKind
  /** The trade group of the line (an added line reaches that group's RFQ). */
  tradeGroupId: string | null
  qtyBefore?: string | null
  qtyAfter?: string | null
  uom?: string | null
  specAfter?: string | null
}

export interface ImpactRecipient {
  recipientId: string
  status: RecipientStatus
  removed: boolean
  /** YYYY-MM-DD the message may go (the first working day back), when away; else null. */
  awayUntil: string | null
  /** Lines this supplier already priced. */
  quotedLineIds: readonly string[]
}

export interface ImpactRfq {
  rfqId: string
  rfqRef: string
  tradeGroupId: string | null
  /** Lines on the RFQ now (not dropped), with their position as the supplier saw them. */
  lines: ReadonlyArray<{ lineId: string; position: number }>
  recipients: readonly ImpactRecipient[]
}

export interface RfqImpact {
  rfqId: string
  rfqRef: string
  changes: LineChange[]
  kinds: LineChangeKind[]
  affected: Array<{ recipientId: string; reason: string }>
  deferred: Array<{ recipientId: string; until: string }>
  leavesEmpty: boolean
}

export interface ChangeImpact {
  rfqs: RfqImpact[]
  untouched: string[]
}

const ACTIVE: ReadonlySet<RecipientStatus> = new Set([
  'sent',
  'opened',
  'auto_reply',
  'no_reply',
  'replied_question',
  'partial_quote',
  'quoted',
])

const KIND_ORDER: readonly LineChangeKind[] = [
  'change_quantity',
  'spec_update',
  'drop_lines',
  'add_lines',
]

export function impactOfChanges(
  changes: readonly LineChange[],
  rfqs: readonly ImpactRfq[],
  today: string
): ChangeImpact {
  const out: RfqImpact[] = []
  const untouched: string[] = []
  for (const rfq of rfqs) {
    const onRfq = new Set(rfq.lines.map((l) => l.lineId))
    const mine = changes.filter((c) =>
      c.kind === 'add_lines'
        ? !!c.tradeGroupId && c.tradeGroupId === rfq.tradeGroupId && !onRfq.has(c.lineId)
        : onRfq.has(c.lineId)
    )
    if (!mine.length) {
      untouched.push(rfq.rfqRef)
      continue
    }
    const changed = mine.filter((c) => c.kind !== 'add_lines')
    const added = mine.filter((c) => c.kind === 'add_lines')
    const no = (c: LineChange) => c.lineNo
    const affected: RfqImpact['affected'] = []
    const deferred: RfqImpact['deferred'] = []
    for (const r of rfq.recipients) {
      if (r.removed || !ACTIVE.has(r.status)) continue
      const quoted = changed.filter((c) => r.quotedLineIds.includes(c.lineId))
      const first = changed[0]
      const reason = first
        ? quoted.length
          ? `Quoted line ${quoted.map(no).join(', ')} · revise${added.length ? ' and add' : ''}`
          : `Asked line ${changed.map(no).join(', ')} · not yet quoted`
        : `Asked to quote line ${added.map(no).join(', ')} (new)`
      if (r.awayUntil && r.awayUntil > today)
        deferred.push({ recipientId: r.recipientId, until: r.awayUntil })
      else affected.push({ recipientId: r.recipientId, reason })
    }
    const dropped = new Set(mine.filter((c) => c.kind === 'drop_lines').map((c) => c.lineId))
    out.push({
      rfqId: rfq.rfqId,
      rfqRef: rfq.rfqRef,
      changes: mine,
      kinds: KIND_ORDER.filter((k) => mine.some((c) => c.kind === k)),
      affected,
      deferred,
      leavesEmpty:
        !added.length && rfq.lines.length > 0 && rfq.lines.every((l) => dropped.has(l.lineId)),
    })
  }
  return { rfqs: out, untouched }
}

/**
 * The sentence of an RFQ update (board 139): "please revise line 2 quantity to 30 pcs and please also quote:".
 * Positions are the supplier's (the line as numbered on their RFQ); added lines follow in a table.
 */
export function changeSentence(
  changes: readonly LineChange[],
  positionOf: (c: LineChange) => number
): string {
  const parts: string[] = []
  for (const c of changes) {
    const n = positionOf(c)
    if (c.kind === 'change_quantity')
      parts.push(
        `please revise line ${n} quantity to ${c.qtyAfter ?? ''}${c.uom ? ` ${c.uom}` : ''}`.trim()
      )
    else if (c.kind === 'spec_update')
      parts.push(`please note line ${n} now reads: ${c.specAfter ?? ''}`.trim())
    else if (c.kind === 'drop_lines') parts.push(`line ${n} is no longer required`)
  }
  const adds = changes.some((c) => c.kind === 'add_lines')
  if (adds) parts.push('please also quote:')
  if (!parts.length) return ''
  const s = parts.join(' and ')
  return adds ? s : `${s}.`
}
