import 'server-only'
import {
  canTransition,
  transitionTender,
  type EnquiryStage,
  type TenderStatusValue,
} from '@indus/ops-core'
import { opsDb, Prisma, type $Enums } from '@indus/ops-db'
import type { AuditEntry } from '../../lib/audit'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor } from '../assistant/write-tracked'
import { changeEnquiryStage } from '../enquiry/transition'
import { createTask } from '../tasks/tasks'
import { resolveByKey } from '../notify/resolve'
import { completeness, downloadDecision } from '@indus/ops-core'
import { incompletePackRule } from './bid-pack-build'

/**
 * Submission and outcome (S32-T05, board 176). A person records the submission (portal by hand, email, hand
 * delivery) with its time, receipt reference and receipt file: Owner only, re-checked here. The tender moves
 * through the ops-core tender machine; the enquiry follows (quoted on submission, lost on not awarded with the
 * reason and winning price for the win/loss report, closed on withdrawal). The Assistant never logs in to a portal.
 */
type Actor = { id: string; role: 'owner' | 'helper' }

/** After the commit: the closing-day alert has nothing left to say. */
export async function resolveClosingAlert(tenderId: string): Promise<void> {
  await resolveByKey(`tender-closing-missing:${tenderId}`, 'resolved')
}

export async function recordSubmission(
  tenderId: string,
  i: {
    method: $Enums.SubmissionMethod
    submittedAt: Date
    receiptRef: string | null
    receiptFileId: string | null
    version: number
  },
  actor: Actor
): Promise<AuditEntry[]> {
  if (actor.role !== 'owner') throw new SafeError('Only the Owner records a tender submission.')
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const t = await tx.tender.findUniqueOrThrow({
      where: { id: tenderId },
      select: {
        status: true,
        version: true,
        enquiryId: true,
        tenderRef: true,
        enquiry: { select: { stage: true } },
      },
    })
    if (t.version !== i.version)
      throw new SafeError('Someone changed this tender since you opened it. Reload and try again.')
    const draft = transitionTender(t.status as TenderStatusValue, 'submitted')
    const build = await tx.bidPackBuild.findFirst({
      where: { tenderId, status: 'done' },
      orderBy: { version: 'desc' },
      select: { pdfFileId: true },
    })
    await tx.tender.update({
      where: { id: tenderId },
      data: {
        status: 'submitted',
        submittedAt: i.submittedAt,
        submittedById: actor.id,
        submittedVia: i.method,
        submissionReceiptRef: i.receiptRef,
        receiptFileId: i.receiptFileId,
        packFileId: build?.pdfFileId ?? null,
        version: { increment: 1 },
      },
    })
    await tx.tenderPlanStep.updateMany({
      where: { tenderId, key: 'submission' },
      data: { actualAt: i.submittedAt, status: 'done' },
    })
    const stage = t.enquiry.stage as EnquiryStage
    // The submitted bid is the priced offer: it counts as the quotation sent.
    if (stage !== 'quoted' && canTransition(stage, 'quoted', { hasSentQuotation: true }).ok)
      await changeEnquiryStage(tx, {
        enquiryId: t.enquiryId,
        to: 'quoted',
        ctx: { hasSentQuotation: true },
        actor: { kind: 'user', id: actor.id },
        note: `Tender ${t.tenderRef} submitted`,
      })
    return [
      {
        subjectType: 'enquiry',
        subjectId: t.enquiryId,
        enquiryId: t.enquiryId,
        kind: 'status',
        field: 'tender.status',
        before: draft.before,
        after: draft.after,
        note: `${t.tenderRef} submitted ${i.method === 'portal' ? 'on the portal' : i.method === 'email' ? 'by email' : 'by hand'}${i.receiptRef ? ` · receipt ${i.receiptRef}` : ''}`,
      },
    ]
  }, TX_OPTIONS)
}

export async function setTenderOutcome(
  tenderId: string,
  o: {
    status: 'under_evaluation' | 'clarification_requested' | 'awarded' | 'not_awarded' | 'withdrawn'
    note?: string | null
    awardPoRef?: string | null
    lostReason?: $Enums.LostReason | null
    winningPrice?: string | null
    winningCurrency?: string | null
    version: number
  },
  actor: Actor
): Promise<AuditEntry[]> {
  if (['awarded', 'not_awarded', 'withdrawn'].includes(o.status) && actor.role !== 'owner')
    throw new SafeError('Only the Owner records the award, a loss or a withdrawal.')
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const t = await tx.tender.findUniqueOrThrow({
      where: { id: tenderId },
      select: {
        status: true,
        version: true,
        enquiryId: true,
        tenderRef: true,
        enquiry: { select: { stage: true } },
      },
    })
    if (t.version !== o.version)
      throw new SafeError('Someone changed this tender since you opened it. Reload and try again.')
    const draft = transitionTender(t.status as TenderStatusValue, o.status, {
      reason: o.note ?? null,
    })
    await tx.tender.update({
      where: { id: tenderId },
      data: {
        status: o.status,
        outcomeNote: o.note ?? null,
        ...(o.awardPoRef ? { awardPoRef: o.awardPoRef } : {}),
        version: { increment: 1 },
      },
    })
    const stage = t.enquiry.stage as EnquiryStage
    const who = { kind: 'user' as const, id: actor.id }
    if (
      o.status === 'not_awarded' &&
      canTransition(stage, 'lost', { lostReason: o.lostReason ?? 'other' }).ok
    )
      await changeEnquiryStage(tx, {
        enquiryId: t.enquiryId,
        to: 'lost',
        ctx: { lostReason: o.lostReason ?? 'other' },
        actor: who,
        note: `Tender ${t.tenderRef} not awarded`,
        data: {
          lostReason: o.lostReason ?? 'other',
          ...(o.winningPrice
            ? {
                lostWinningPrice: new Prisma.Decimal(o.winningPrice),
                lostWinningCcy: o.winningCurrency ?? null,
              }
            : {}),
          closedAt: new Date(),
          closeNote: o.note ?? null,
        },
      })
    if (o.status === 'withdrawn' && canTransition(stage, 'closed', { closedReason: 'other' }).ok)
      await changeEnquiryStage(tx, {
        enquiryId: t.enquiryId,
        to: 'closed',
        ctx: { closedReason: 'other' },
        actor: who,
        note: `Tender ${t.tenderRef} withdrawn`,
        data: {
          closedReason: 'other',
          closeNote: o.note ?? 'Tender withdrawn',
          closedAt: new Date(),
        },
      })
    if (o.status === 'awarded' && !o.awardPoRef)
      await createTask(tx, actor, {
        title: `Upload the award PO for ${t.tenderRef}`,
        kind: 'general',
        dueAt: null,
        durationMinutes: 15,
        assigneeId: actor.role === 'owner' ? actor.id : null,
        notes: 'The tender was awarded; add the buyer’s PO so the PO check opens.',
        enquiryId: t.enquiryId,
      })
    return [
      {
        subjectType: 'enquiry',
        subjectId: t.enquiryId,
        enquiryId: t.enquiryId,
        kind: 'status',
        field: 'tender.status',
        before: draft.before,
        after: draft.after,
        ...(o.note ? { note: o.note } : {}),
      },
    ]
  }, TX_OPTIONS)
}

/** The pack file a download serves, after the incomplete-pack rule. */
export async function downloadBidPack(
  tenderId: string,
  which: 'pdf' | 'zip',
  confirmIncomplete: boolean
): Promise<{ url: string | null; confirmText: string | null; version: number | null }> {
  const [build, items, rule] = await Promise.all([
    opsDb.bidPackBuild.findFirst({
      where: { tenderId, status: 'done' },
      orderBy: { version: 'desc' },
      select: { version: true, pdfFileId: true, zipFileId: true },
    }),
    opsDb.bidPackItem.findMany({ where: { tenderId } }),
    incompletePackRule(),
  ])
  if (!build) throw new SafeError('Build the pack first.')
  const c = completeness(
    items.map((it) => ({
      label: it.label,
      status: it.status,
      missingCount: it.status === 'missing' ? 1 : 0,
      stale: it.stale,
      required: it.required,
      detail: it.note,
    }))
  )
  const d = downloadDecision(rule, c)
  if (!d.allowed) throw new SafeError(d.reason ?? 'The pack is not complete.')
  if (d.confirmText && !confirmIncomplete)
    return { url: null, confirmText: d.confirmText, version: build.version }
  const fileId = which === 'pdf' ? build.pdfFileId : build.zipFileId
  if (!fileId) throw new SafeError('That file is not in the last build.')
  return { url: `/api/files/${fileId}`, confirmText: null, version: build.version }
}
