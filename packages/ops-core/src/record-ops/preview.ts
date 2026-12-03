import { lineRanges, type DedupeResult } from './lines'

/**
 * What a link, move or merge will do, in board 210's sentences (S31-T04), and what stops it. Pure: the server
 * gathers the graph, this words it. A preview with a block cannot be applied.
 */
export type RecordOperationKindName =
  'move_message' | 'move_document' | 'move_line' | 'merge_enquiries' | 'split_enquiry'

export interface OperationPreview {
  moves: string[]
  stays: string[]
  creates: string[]
  closes: string[]
  warnings: string[]
  blocks: string[]
  /** Merges and splits cannot be reversed after the undo window; the page says so before applying. */
  finalAfterUndo: boolean
}

export interface EnquiryNode {
  id: string
  ref: string
  clientId: string | null
  clientName: string | null
  /** Quotations already sent to the client. */
  sentQuotations: number
  hasOrder: boolean
  lines: number
}

export interface OperationGraph {
  kind: RecordOperationKindName
  from: EnquiryNode
  to?: EnquiryNode | null
  /** move_message: the message came from the client side (a client message), or a supplier. */
  messageSide?: 'client' | 'supplier' | 'other'
  quotes?: Array<{ ref: string; lines: number; targetNos: number[]; unsure: number }>
  questions?: number
  supplierNames?: string[]
  dedupe?: DedupeResult
  rfqs?: string[]
  clientRefs?: string[]
  splitLines?: number[]
  /** Emails from the affected records that are scheduled or sending. */
  queuedSends: number
  documentLabel?: string
}

const empty = (): OperationPreview => ({
  moves: [],
  stays: [],
  creates: [],
  closes: [],
  warnings: [],
  blocks: [],
  finalAfterUndo: false,
})

export function buildPreview(g: OperationGraph): OperationPreview {
  const p = empty()
  if (g.queuedSends > 0) p.blocks.push('Wait until the queued email has gone or undo it first.')
  const to = g.to ?? null
  const differentClient =
    !!to && !!g.from.clientId && !!to.clientId && g.from.clientId !== to.clientId

  switch (g.kind) {
    case 'move_message': {
      if (!to) break
      if (differentClient) {
        if (g.messageSide === 'client')
          p.warnings.push(
            `Different client — moving will not share anything with ${to.clientName ?? 'the other client'}.`
          )
        else if (g.messageSide !== 'supplier')
          p.blocks.push('This email belongs to another client’s enquiry.')
      }
      p.moves.push(`The email, from ${g.from.ref} to ${to.ref}`)
      for (const q of g.quotes ?? []) {
        p.moves.push(
          `Captured quote ${q.ref} (${q.lines} line${q.lines === 1 ? '' : 's'} remapped to ${to.ref} lines ${lineRanges(q.targetNos) || 'none'})`
        )
        if (q.unsure > 0)
          p.blocks.push(
            `${q.unsure} line${q.unsure === 1 ? '' : 's'} of ${q.ref} need a line chosen by hand first.`
          )
      }
      if (g.questions)
        p.moves.push(
          `${g.questions} question${g.questions === 1 ? '' : 's'}${g.supplierNames?.length ? ` from ${g.supplierNames.join(', ')}` : ''}`
        )
      p.moves.push('Gmail labels follow the record')
      break
    }
    case 'move_document':
      if (to) p.moves.push(`${g.documentLabel ?? 'The document'}, from ${g.from.ref} to ${to.ref}`)
      break
    case 'move_line':
      if (!to) break
      if (differentClient)
        p.blocks.push('A line can only move between enquiries of the same client.')
      p.moves.push(`The line, from ${g.from.ref} to ${to.ref} (as line ${to.lines + 1})`)
      p.warnings.push(
        'Trade groups and supplier RFQs that held the line are listed on both enquiries afterwards.'
      )
      break
    case 'merge_enquiries': {
      if (!to) break
      p.finalAfterUndo = true
      if (differentClient) p.blocks.push('These enquiries belong to different clients.')
      if (g.from.sentQuotations > 0 && to.sentQuotations > 0)
        p.blocks.push('Both enquiries have sent quotations. Link them instead.')
      else if (g.from.sentQuotations > 0 || g.from.hasOrder)
        p.blocks.push(`${g.from.ref} has a sent quotation or an order. Keep ${g.from.ref} instead.`)
      const d = g.dedupe
      const keptCount = d ? d.kept.length : g.from.lines
      const total = to.lines + keptCount
      const dup = d?.dropped[0]
      p.moves.push(
        `Lines ${to.lines} + ${g.from.lines} → ${total}${dup ? ` (duplicate “${dup.line.description} × ${Number(dup.line.qty)}” kept once)` : ''}`
      )
      for (const f of d?.flagged ?? [])
        p.warnings.push(
          `Line ${f.line.no} repeats line ${f.sameAs.no} with another quantity; both are kept.`
        )
      if (g.clientRefs?.length) p.stays.push(`Client refs kept: ${g.clientRefs.join(', ')}`)
      for (const r of g.rfqs ?? []) p.moves.push(`Supplier RFQ ${r} moves to ${to.ref}`)
      p.moves.push('Emails, documents, questions and tasks move with it')
      p.closes.push(`${g.from.ref} closes as “Merged into ${to.ref}”; links redirect`)
      break
    }
    case 'split_enquiry': {
      p.finalAfterUndo = true
      const n = g.splitLines?.length ?? 0
      if (n === 0) p.blocks.push('Choose the lines that go to the new enquiry.')
      if (n >= g.from.lines) p.blocks.push('Leave at least one line on the original enquiry.')
      p.creates.push(
        `A new enquiry for ${g.from.clientName ?? 'the same client'} with lines ${lineRanges(g.splitLines ?? [])}`
      )
      p.stays.push(
        `${g.from.lines - n} line${g.from.lines - n === 1 ? '' : 's'} stay on ${g.from.ref}`
      )
      p.stays.push('Both keep the client thread; the acknowledgement mentions both refs')
      break
    }
  }
  return p
}
