import 'server-only'
import { opsDb, Prisma, type RevisionReason } from '@indus/ops-db'
import { SafeError } from '../../../lib/safe-message'
import { TX_OPTIONS } from '../../../lib/tx-options'
import { setActor, writeTracked } from '../../assistant/write-tracked'
import { priceQuotation } from '../../pricing/price-quotation'
import { walkEnquiryTo } from '../transition'

/**
 * A revision draft (S23-T01 step 4, S23-T02): a new draft quotation of kind `revision` that supersedes the live
 * quotation, keeps its base number (numbered INDUS/Q<base>-R<n> at approval), and is priced by the S17 engine from
 * the enquiry's lines as they are now. One open revision per quotation: a second request opens the existing one.
 *
 *   revisionReadiness   every line a client revision sent back for a price has a current selection again
 *   draftRevision       creates the draft and prices it (the Pricing and Quotation tabs then show R<n>)
 */

export interface Readiness {
  ready: boolean
  waiting: number[]
  label: string | null
}

/** The latest applied, undrafted client revision: are its re-quoted and added lines priced again? */
export async function revisionReadiness(enquiryId: string): Promise<Readiness> {
  const rev = await opsDb.enquiryRevision.findFirst({
    where: { enquiryId, appliedAt: { not: null } },
    orderBy: { appliedAt: 'desc' },
    select: { label: true, appliedAt: true },
  })
  if (!rev) return { ready: false, waiting: [], label: null }
  const live = await opsDb.quotation.findFirst({
    where: {
      enquiryId,
      supersededBy: null,
      sentAt: { not: null },
      status: { in: ['sent', 'viewed', 'evaluating'] },
    },
    select: { id: true, revision: true },
  })
  // Drafted already (or the revision belongs to an older quotation): nothing to do.
  if (!live || `R${live.revision + 1}` !== rev.label)
    return { ready: false, waiting: [], label: rev.label }
  const open = await opsDb.quotation.findFirst({
    where: { supersedesId: live.id },
    select: { id: true },
  })
  if (open) return { ready: false, waiting: [], label: rev.label }
  // Lines in Sourcing (sent back by the revision, or added by it) wait for a selection.
  const waiting = await opsDb.enquiryLine.findMany({
    where: {
      enquiryId,
      cancelledAt: null,
      status: { in: ['open', 'sourcing'] },
      OR: [{ selectedQuoteLineId: null }, { qtyChangedAt: { gt: rev.appliedAt! } }],
    },
    select: { no: true, selectedQuoteLine: { select: { createdAt: true } } },
  })
  const stillWaiting = waiting
    .filter((l) => !l.selectedQuoteLine || l.selectedQuoteLine.createdAt <= rev.appliedAt!)
    .map((l) => l.no)
  return { ready: stillWaiting.length === 0, waiting: stillWaiting, label: rev.label }
}

/** Create the revision draft and price it; returns its id (an existing open revision is returned as it is). */
export async function draftRevision(
  i: {
    quotationId: string
    reason: RevisionReason
    note?: string | null
  },
  by: { id: string } | null
): Promise<{ quotationId: string; label: string; created: boolean }> {
  const prev = await opsDb.quotation.findUnique({
    where: { id: i.quotationId },
    select: {
      id: true,
      enquiryId: true,
      status: true,
      number: true,
      baseNumber: true,
      revision: true,
      kind: true,
      supersededBy: { select: { id: true, revision: true } },
      clientId: true,
      attentionId: true,
      clientRef: true,
      currency: true,
      incoterm: true,
      incotermPlace: true,
      validityDays: true,
      vatTreatment: true,
      vatNoteLine: true,
      termsPresetId: true,
      roundingRule: true,
      globalMarginPct: true,
      stampMode: true,
      notes: true,
    },
  })
  if (!prev) throw new SafeError('That quotation was not found.')
  if (prev.supersededBy)
    return {
      quotationId: prev.supersededBy.id,
      label: `R${prev.supersededBy.revision}`,
      created: false,
    }
  if (!['sent', 'viewed', 'evaluating'].includes(prev.status) || !prev.baseNumber)
    throw new SafeError('Only a sent quotation is revised; change the draft instead.')
  if (prev.kind === 'supplementary')
    throw new SafeError('A supplementary quotation is not revised; revise the main quotation.')
  const label = `R${prev.revision + 1}`
  const actor = by ? { kind: 'user' as const, id: by.id } : { kind: 'system' as const }
  const id = await opsDb.$transaction(async (tx) => {
    await setActor(tx, actor)
    let created = ''
    await writeTracked(
      tx,
      {
        actor,
        enquiryId: prev.enquiryId,
        subjectType: 'quotation',
        subjectId: prev.id,
        changes: [{ field: 'revision', before: null, after: label, kind: 'documents' }],
        note: `${prev.number} ${label} drafted`,
      },
      async (t) => {
        created = (
          await t.quotation.create({
            data: {
              enquiryId: prev.enquiryId,
              kind: 'revision',
              supersedesId: prev.id,
              baseNumber: prev.baseNumber,
              revision: prev.revision + 1,
              revisionReason: i.reason,
              revisionNote: i.note ?? null,
              printChangesNote: true,
              status: 'draft',
              clientId: prev.clientId,
              attentionId: prev.attentionId,
              clientRef: prev.clientRef,
              currency: prev.currency,
              incoterm: prev.incoterm,
              incotermPlace: prev.incotermPlace,
              validityDays: prev.validityDays,
              vatTreatment: prev.vatTreatment,
              vatNoteLine: prev.vatNoteLine,
              termsPresetId: prev.termsPresetId,
              ...(prev.roundingRule
                ? { roundingRule: prev.roundingRule as Prisma.InputJsonValue }
                : {}),
              globalMarginPct: prev.globalMarginPct,
              stampMode: prev.stampMode,
              notes: prev.notes,
              createdById: by?.id ?? null,
            },
            select: { id: true },
          })
        ).id
      }
    )
    await walkEnquiryTo(tx, { enquiryId: prev.enquiryId, to: 'pricing', actor })
    return created
  }, TX_OPTIONS)
  // The S17 engine prices the draft as the enquiry's open quotation (fresh FX snapshot, the lines as they are now).
  await priceQuotation(prev.enquiryId, by)
  return { quotationId: id, label, created: true }
}

/** ops.revision.ready: draft the client revision once it is ready. Returns what it did. */
export async function draftWhenReady(
  enquiryId: string
): Promise<'drafted' | 'waiting' | 'nothing'> {
  const r = await revisionReadiness(enquiryId)
  if (!r.label) return 'nothing'
  if (!r.ready) return r.waiting.length ? 'waiting' : 'nothing'
  const live = await opsDb.quotation.findFirst({
    where: {
      enquiryId,
      supersededBy: null,
      sentAt: { not: null },
      status: { in: ['sent', 'viewed', 'evaluating'] },
    },
    select: { id: true },
  })
  if (!live) return 'nothing'
  await draftRevision({ quotationId: live.id, reason: 'client_revision' }, null)
  return 'drafted'
}
