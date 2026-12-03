import 'server-only'
import { opsDb, Prisma } from '@indus/ops-db'
import { emitEvent } from '../../inngest/emit'
// Registers every action module, so the requests below find their definitions in any caller.
import '../assistant/actions'
import { actionDefinition } from '../assistant/registry'
import { requestAction } from '../assistant/request'
import { writeTracked } from '../assistant/write-tracked'
import { bumpIntake } from './live'
import { fillWebsiteBatch } from './attachments'
import type { FollowUp } from './process'

/**
 * After a website submission's records commit (S19-T03). Each export is one Inngest step in
 * `ops.intake.consume` / `ops.intake.sweep`; each is idempotent (event ids, existing-row checks).
 *
 *   fill        the message and files into the website intake batch (#5 reads them)
 *   announce    ops/enquiry.created for a new enquiry; ops/callback.created for a call-back
 *   requests    ack_website (the one-acknowledgement rule lives in the action); #7 for a new enquiry with
 *               nothing to read; the quick read (qualify_enquiry) at once when there is nothing to wait for,
 *               otherwise when the batch settles
 */
export const CALLBACK_CREATED = 'ops/callback.created' as const

export async function fillBatch(f: FollowUp): Promise<{ queued: number; refused: number }> {
  if (!f.batchId) return { queued: 0, refused: 0 }
  const out = await fillWebsiteBatch({
    batchId: f.batchId,
    submissionId: f.submissionId,
    message: f.message,
    attachments: f.attachments,
  })
  // Nothing could be queued (every file refused, no text): the batch is settled already.
  if (!out.queued) await settleWebsiteBatch(f.batchId)
  return { queued: out.queued, refused: out.refused.length }
}

export async function announce(f: FollowUp): Promise<void> {
  if (f.enquiryCreated && f.enquiryId)
    await emitEvent({
      name: 'ops/enquiry.created',
      id: `enquiry-created:${f.enquiryId}`,
      data: { enquiryId: f.enquiryId, ref: f.enquiryRef, actionId: null },
    })
  if (f.callbackRequestId && f.kind === 'callback')
    await emitEvent({
      name: CALLBACK_CREATED,
      id: `callback-created:${f.callbackRequestId}`,
      // `id` is what ops.callback.alert's cancelOn matches against ops/callback.called.
      data: { id: f.callbackRequestId, callbackRequestId: f.callbackRequestId },
    })
}

export async function requestFollowUps(f: FollowUp): Promise<string[]> {
  const asked: string[] = []
  if (f.acknowledge && actionDefinition('ack_website')) {
    const onEnquiry = f.kind === 'website_rfq' && f.enquiryId
    asked.push(
      await requestAction({
        actionKey: 'ack_website',
        subjectType: onEnquiry ? 'enquiry' : 'callback_request',
        subjectId: onEnquiry ? f.enquiryId! : f.callbackRequestId!,
        ...(onEnquiry ? { enquiryId: f.enquiryId! } : {}),
        trigger: 'intake.website',
        origin: 'live',
        sourceVersion: f.submissionId,
      })
    )
  }
  if (f.askForLines && f.enquiryId)
    asked.push(
      await requestAction({
        actionKey: 'ask_client_questions',
        subjectType: 'enquiry',
        subjectId: f.enquiryId,
        enquiryId: f.enquiryId,
        trigger: 'intake.website',
        origin: 'live',
        sourceVersion: `nolines:${f.submissionId}`,
      })
    )
  // Nothing for #5 to read: the quick read can run now.
  if (f.enquiryCreated && f.enquiryId && !f.batchId && actionDefinition('qualify_enquiry'))
    asked.push(await requestQualify(f.enquiryId, f.enquiryRef ?? f.enquiryId))
  return asked
}

function requestQualify(enquiryId: string, ref: string): Promise<string> {
  return requestAction({
    actionKey: 'qualify_enquiry',
    subjectType: 'enquiry',
    subjectId: enquiryId,
    enquiryId,
    trigger: 'enquiry.created',
    origin: 'live',
    sourceVersion: ref,
  })
}

/**
 * A website batch whose files have all settled (capture's `settled` step, through requestEnquiryWhenSettled):
 * the Sure and Likely lines with a quantity join the batch's enquiry, each Unsure one becomes a question card
 * (resolve_extracted_line), and the quick read runs. Nothing read at all on an enquiry with no lines → #7 asks
 * the visitor for part numbers or nameplate photos. The batch is claimed (open → confirmed) first, so a second
 * settle does nothing.
 */
export async function settleWebsiteBatch(batchId: string): Promise<{
  lines: number
  unsure: number
  asked: boolean
} | null> {
  const b = await opsDb.intakeBatch.findUnique({
    where: { id: batchId },
    select: {
      id: true,
      source: true,
      status: true,
      version: true,
      enquiryId: true,
      files: { where: { status: { in: ['queued', 'extracting'] } }, select: { id: true } },
    },
  })
  if (!b || b.source !== 'website' || b.status !== 'open' || !b.enquiryId || b.files.length)
    return null
  const enquiryId = b.enquiryId

  const result = await opsDb.$transaction(async (tx) => {
    const claim = await tx.intakeBatch.updateMany({
      where: { id: b.id, status: 'open', version: b.version },
      data: { status: 'confirmed', confirmedAt: new Date(), version: { increment: 1 } },
    })
    if (claim.count !== 1) return null
    const candidates = await tx.intakeLineCandidate.findMany({
      where: { batchId: b.id, decision: { notIn: ['removed', 'merged'] }, duplicateOfId: null },
      orderBy: { ord: 'asc' },
      select: {
        id: true,
        description: true,
        qty: true,
        uom: true,
        partNo: true,
        make: true,
        spec: true,
        certification: true,
        clientRef: true,
        confidence: true,
        partId: true,
        partMatch: true,
        catalogueProductId: true,
        sourcePage: true,
        spanIds: true,
        fieldSpans: true,
        file: { select: { storedFileId: true, actionId: true } },
      },
    })
    const writable = candidates.filter(
      (c) => (c.confidence === 'sure' || c.confidence === 'likely') && c.qty
    )
    const unsure = candidates.filter((c) => !writable.includes(c))
    const e = await tx.enquiry.findUniqueOrThrow({
      where: { id: enquiryId },
      select: { ref: true, _count: { select: { lines: true } } },
    })
    if (writable.length) {
      const last = await tx.enquiryLine.findFirst({
        where: { enquiryId },
        orderBy: { no: 'desc' },
        select: { no: true },
      })
      const start = (last?.no ?? 0) + 1
      await writeTracked(
        tx,
        {
          actor: { kind: 'assistant' },
          enquiryId,
          subjectType: 'enquiry',
          subjectId: enquiryId,
          changes: [
            {
              field: 'lines',
              before: e._count.lines,
              after: e._count.lines + writable.length,
              kind: 'quantity',
            },
          ],
          note: `${writable.length} line${writable.length === 1 ? '' : 's'} read from the website form`,
        },
        async (t) => {
          await t.enquiryLine.createMany({
            data: writable.map((c, n) => ({
              enquiryId,
              no: start + n,
              clientPartNo: c.partNo,
              clientItemCode: c.clientRef,
              description: c.description,
              qty: c.qty!,
              uom: c.uom ?? 'EA',
              specNotes: c.spec,
              requestedMake: c.make,
              requiredCertification: c.certification,
              partId: c.partId,
              matchConfidence: c.partId ? (c.partMatch === 'fuzzy' ? 'likely' : 'sure') : null,
              catalogueProductId: c.catalogueProductId,
              sourceDocumentId: c.file?.storedFileId ?? null,
              sourcePage: c.sourcePage,
              sourceSpan: { spanIds: c.spanIds, fieldSpans: c.fieldSpans } as Prisma.InputJsonValue,
              extractionConfidence: c.confidence,
              extractedByActionId: c.file?.actionId ?? null,
            })),
          })
          await t.intakeLineCandidate.updateMany({
            where: { id: { in: writable.map((c) => c.id) } },
            data: { decision: 'accepted' },
          })
        }
      )
    }
    await bumpIntake(b.id, tx)
    return {
      ref: e.ref,
      lines: writable.length,
      unsure: unsure.map((c) => c.id),
      empty: !writable.length && !unsure.length && e._count.lines === 0,
    }
  })
  if (!result) return null

  for (const id of result.unsure)
    await requestAction({
      actionKey: 'resolve_extracted_line',
      subjectType: 'enquiry',
      subjectId: enquiryId,
      enquiryId,
      trigger: 'intake.website',
      origin: 'live',
      sourceVersion: id,
    })
  if (result.empty)
    await requestAction({
      actionKey: 'ask_client_questions',
      subjectType: 'enquiry',
      subjectId: enquiryId,
      enquiryId,
      trigger: 'intake.website',
      origin: 'live',
      sourceVersion: `nolines:${b.id}`,
    })
  if (actionDefinition('qualify_enquiry')) await requestQualify(enquiryId, result.ref)
  return { lines: result.lines, unsure: result.unsure.length, asked: result.empty }
}
