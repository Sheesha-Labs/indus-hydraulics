import 'server-only'
import { canAutoConfirm, canTransitionSupplierQuote } from '@indus/ops-core'
import { opsDb, type $Enums } from '@indus/ops-db'
import { SafeError } from '../../../lib/safe-message'
import { bumpCounters } from '../live-counter'
import { rfqsLiveKey } from '../../sourcing/recipient-transition'
import { registerAction } from '../registry'
import type { ActionDefinition, ProposalDraft } from '../types'
import { writeTracked } from '../write-tracked'

/**
 * `capture_supplier_quotes` (#17, S15-T03; assistant-actions row 17). ops.quote.capture has already read the
 * supplier's reply into a supplier_quote with sources, spans, lines and exceptions; this action decides what a
 * person sees. It confirms on its own only when there is no exception, every line is Sure and the level allows it
 * (Do and tell; Careful's seed asks). Otherwise one Review card per quote: the board 143 exception cards when
 * anything asks, a confirm card otherwise. Confirm is refused while an exception is open. Undo of an automatic
 * confirm puts the quote back to Needs review while nothing has been built on it.
 */
export interface CaptureCardInput {
  quoteId: string
  status: $Enums.SupplierQuoteStatus
  enquiryId: string
  enquiryRef: string
  rfqRef: string | null
  supplier: string
  supplierRef: string | null
  version: number
  currency: string | null
  lines: number
  asked: number
  allSure: boolean
  openExceptions: Array<{ id: string; kind: string; line: number | null }>
  totalsMatch: boolean | null
  matchedBy: string | null
  printedTotal: string | null
}

const definition: ActionDefinition<CaptureCardInput, CaptureCardInput> = {
  key: 'capture_supplier_quotes',
  group: 'quotes',
  aiPurpose: 'other',
  external: false,
  concurrencyGroup: 'quotes',
  surface: 'review',
  batchable: true,

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const q = await opsDb.supplierQuote.findUniqueOrThrow({
      where: { id: request.subjectId },
      select: {
        id: true,
        status: true,
        version: true,
        supplierRef: true,
        currency: true,
        totalsMatch: true,
        printedTotal: true,
        flags: true,
        enquiry: { select: { id: true, ref: true } },
        rfq: {
          select: { ref: true, _count: { select: { lines: { where: { droppedAt: null } } } } },
        },
        supplier: { select: { name: true } },
        lines: { select: { sourceHighlight: true, mappingConfidence: true } },
        exceptions: {
          where: { status: 'open' },
          select: { id: true, kind: true, details: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    })
    const sure = (h: unknown) => (h as { confidence?: string } | null)?.confidence === 'sure'
    return {
      input: {
        quoteId: q.id,
        status: q.status,
        enquiryId: q.enquiry.id,
        enquiryRef: q.enquiry.ref,
        rfqRef: q.rfq?.ref ?? null,
        supplier: q.supplier.name,
        supplierRef: q.supplierRef,
        version: q.version,
        currency: q.currency,
        lines: q.lines.length,
        asked: q.rfq?._count.lines ?? q.lines.length,
        allSure:
          q.lines.length > 0 &&
          q.lines.every((l) => sure(l.sourceHighlight) && l.mappingConfidence === 'sure'),
        openExceptions: q.exceptions.map((e) => ({
          id: e.id,
          kind: e.kind,
          line: ((e.details as { line?: number } | null)?.line ?? null) as number | null,
        })),
        totalsMatch: q.totalsMatch,
        matchedBy: ((q.flags as { matchedBy?: string } | null)?.matchedBy ?? null) as string | null,
        printedTotal: q.printedTotal,
      },
      versions: { quote: q.id, exceptions: q.exceptions.length, status: q.status },
    }
  },

  async propose(input) {
    return {
      ok: true,
      out: input,
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out) {
    const noFlags = out.openExceptions.length === 0
    const checks = [
      {
        label: noFlags
          ? 'No exceptions'
          : `${out.openExceptions.length} exception${out.openExceptions.length === 1 ? '' : 's'} to resolve`,
        status: noFlags ? ('pass' as const) : ('warn' as const),
      },
      {
        label: out.allSure ? 'Every line Sure' : 'Not every line is Sure',
        status: out.allSure ? ('pass' as const) : ('warn' as const),
      },
      ...(out.totalsMatch === null
        ? []
        : [
            {
              label: out.totalsMatch ? 'Matches the printed totals' : 'Printed total differs',
              status: out.totalsMatch ? ('pass' as const) : ('warn' as const),
            },
          ]),
    ]
    const ok = canAutoConfirm({ noFlags, allSure: out.allSure, levelAllowsAuto: true })
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok
        ? {}
        : {
            unsure: noFlags
              ? [{ field: 'confirm', why: 'Not every line is Sure' }]
              : out.openExceptions.map((e) => ({ field: e.kind, why: `Line ${e.line ?? '—'}` })),
          }),
    }
  },

  toProposal(v): ProposalDraft {
    const i = v.out
    const n = i.openExceptions.length
    return {
      headline: n
        ? `Quote ${i.supplierRef ?? ''} from ${i.supplier}: ${n} exception${n === 1 ? '' : 's'} to resolve`
        : `Confirm quote ${i.supplierRef ?? ''} from ${i.supplier} · ${i.lines} of ${i.asked} lines`,
      reasons: [
        { text: `Matched to ${i.rfqRef ?? 'the RFQ'}${i.matchedBy ? ` by ${i.matchedBy}` : ''}` },
        ...(i.version > 1 ? [{ text: `Revised quote (v${i.version}); v1 superseded` }] : []),
        ...(i.currency ? [] : [{ text: 'No currency printed; AED is not assumed' }]),
      ],
      preview: {
        kind: n ? 'quote_exceptions' : 'quote_confirm',
        quoteId: i.quoteId,
        enquiryRef: i.enquiryRef,
        exceptions: i.openExceptions.map((e) => e.id),
      },
      checks: v.checks,
      confidence: v.confidence,
      onApproveText: n
        ? 'Resolve each exception; the quote is confirmed when the last one is'
        : 'Confirms the quote; Compare uses it',
    }
  },

  async effect(tx, v, ctx) {
    const q = await tx.supplierQuote.findUniqueOrThrow({
      where: { id: v.out.quoteId },
      select: { status: true, _count: { select: { exceptions: { where: { status: 'open' } } } } },
    })
    if (q.status === 'confirmed') return { note: 'Already confirmed' }
    const person = !!ctx.decidedById
    const check = canTransitionSupplierQuote(q.status, 'confirmed', {
      actorIsPerson: person,
      exceptionsResolved: q._count.exceptions === 0,
      noFlags: q._count.exceptions === 0,
      allSure: v.out.allSure,
      levelAllowsAuto: ctx.level === 'do_and_tell' || ctx.level === 'do_quietly',
    })
    if (!check.ok) throw new SafeError(check.reason)
    await writeTracked(
      tx,
      {
        actor: person ? { kind: 'user', id: ctx.decidedById ?? null } : { kind: 'assistant' },
        actionId: ctx.actionId,
        enquiryId: v.out.enquiryId,
        subjectType: 'supplier_quote',
        subjectId: v.out.quoteId,
        changes: [{ field: 'status', before: q.status, after: 'confirmed', kind: 'status' }],
      },
      (t) =>
        t.supplierQuote.update({
          where: { id: v.out.quoteId },
          data: {
            status: 'confirmed',
            confirmedAt: new Date(),
            confirmedById: ctx.decidedById ?? null,
            autoConfirmed: !person,
            captureActionId: ctx.actionId,
          },
        })
    )
    await bumpCounters([rfqsLiveKey(v.out.enquiryRef)], 1, tx)
    return {
      note: person ? 'Confirmed' : 'Captured and confirmed by the Assistant',
      // S16: landed after the commit (ops.landed.compute).
      emit: [
        {
          name: 'ops/quote.confirmed',
          id: `quote-confirmed:${v.out.quoteId}`,
          data: { quoteId: v.out.quoteId, enquiryId: v.out.enquiryId },
        },
      ],
    }
  },

  async undo(tx, action) {
    const id = action.output.quoteId
    const used =
      (await tx.lineSelection.count({ where: { supplierQuoteLine: { quoteId: id } } })) +
      (await tx.quotationLine.count({ where: { sourceQuoteLine: { quoteId: id } } }))
    if (used) throw new SafeError('The quote is already used on Compare or a quotation')
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: action.id,
        enquiryId: action.output.enquiryId,
        subjectType: 'supplier_quote',
        subjectId: id,
        changes: [{ field: 'status', before: 'confirmed', after: 'needs_review', kind: 'status' }],
        note: 'Undo: back to a person',
      },
      (t) =>
        t.supplierQuote.update({
          where: { id },
          data: {
            status: 'needs_review',
            autoConfirmed: false,
            confirmedAt: null,
            confirmedById: null,
          },
        })
    )
  },
}

registerAction(definition)
