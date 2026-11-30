'use server'

import { opsDb } from '@indus/ops-db'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { emitEvent } from '../../../../../../../../inngest/emit'
import { RFQ_DRAFT_REQUESTED } from '../../../../../../../../inngest/sourcing/rfq-draft'
import { defineAction } from '../../../../../../../../lib/define-action'
import { SafeError } from '../../../../../../../../lib/safe-message'
import { writeTracked } from '../../../../../../../../server/assistant/write-tracked'
import {
  addCandidateToRfq,
  createSupplierFromCandidate,
} from '../../../../../../../../server/directory/create-from-candidate'
import { bumpCounters } from '../../../../../../../../server/assistant/live-counter'
import { draftableRfqs } from '../../../../../../../../server/sourcing/draft-rfq'
import { researchLiveKey } from '../../../../../../../../server/sourcing/research'
import '../../../../../../../../server/assistant/actions'

/**
 * Board 124 (S13-T05): two clicks put a candidate on its group's RFQ as a Contact-only supplier with verified
 * contacts only. "Add to this RFQ" adds it as a draft recipient marked first contact and redrafts the RFQ (the
 * send card then always asks); "Add and keep" adds it to the directory only; "Not suitable" sets it aside with a
 * reason (and teaches research); "Add top 6 A-priority" adds the best verified A candidates in one go.
 */
const base = z.object({ runId: z.uuid(), enquiryRef: z.string().min(1).max(40) })
const one = base.extend({ candidateId: z.uuid() })
const paths = (ref: string, runId: string) => {
  revalidatePath(`/enquiries/${ref}/suppliers/research/${runId}`)
  revalidatePath(`/enquiries/${ref}/suppliers`)
  revalidatePath(`/enquiries/${ref}/rfqs`)
}

async function redraft(rfqId: string, enquiryId: string, userId: string): Promise<void> {
  // The S12 draft run keys on the RFQ and its recipients; a new recipient is a new version.
  const ready = (await draftableRfqs(enquiryId)).find((r) => r.id === rfqId)
  if (!ready) return
  await emitEvent({
    name: RFQ_DRAFT_REQUESTED,
    id: `rfq-draft:${rfqId}:${ready.version}`,
    data: { rfqId, enquiryId, userId, version: ready.version },
  })
}

async function candidateRun(candidateId: string, runId: string) {
  const c = await opsDb.researchCandidate.findFirst({
    where: { id: candidateId, runId },
    select: { run: { select: { enquiryId: true, enquiry: { select: { ref: true } } } } },
  })
  if (!c) throw new SafeError('That candidate is not on this search.')
  return c.run
}

export const addToRfqAction = defineAction({
  name: 'sourcing.research.add_to_rfq',
  schema: one,
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const run = await candidateRun(input.candidateId, input.runId)
    const r = await opsDb.$transaction((tx) =>
      addCandidateToRfq(tx, input.candidateId, { id: ctx.user.id })
    )
    await redraft(r.rfqId, run.enquiryId, ctx.user.id)
    await bumpCounters([researchLiveKey(run.enquiry.ref)])
    paths(input.enquiryRef, input.runId)
    return { companyId: r.companyId }
  },
})

export const addAndKeepAction = defineAction({
  name: 'sourcing.research.add_and_keep',
  schema: one,
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const run = await candidateRun(input.candidateId, input.runId)
    const r = await opsDb.$transaction((tx) =>
      createSupplierFromCandidate(tx, input.candidateId, { id: ctx.user.id })
    )
    await bumpCounters([researchLiveKey(run.enquiry.ref)])
    paths(input.enquiryRef, input.runId)
    return { companyId: r.companyId }
  },
})

export const notSuitableAction = defineAction({
  name: 'sourcing.research.not_suitable',
  schema: one.extend({ reason: z.string().trim().min(3, 'Say why in a few words.').max(200) }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const run = await candidateRun(input.candidateId, input.runId)
    await opsDb.$transaction(async (tx) => {
      const c = await tx.researchCandidate.findUniqueOrThrow({
        where: { id: input.candidateId },
        select: { status: true, name: true },
      })
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: ctx.user.id },
          enquiryId: run.enquiryId,
          subjectType: 'research_run',
          subjectId: input.runId,
          changes: [
            { field: 'candidate', before: c.status, after: 'not_suitable', kind: 'decision' },
          ],
          note: `${c.name}: ${input.reason}`,
        },
        (t) =>
          t.researchCandidate.update({
            where: { id: input.candidateId },
            data: {
              status: 'not_suitable',
              notSuitableReason: input.reason,
              decidedById: ctx.user.id,
            },
          })
      )
      // A choice the research learns from (S07 preference signals).
      await tx.preferenceSignal.create({
        data: {
          kind: 'reject',
          actionKey: 'research_suppliers',
          payload: { candidate: c.name, reason: input.reason },
          createdById: ctx.user.id,
        },
      })
    })
    await bumpCounters([researchLiveKey(run.enquiry.ref)])
    paths(input.enquiryRef, input.runId)
    return { done: true }
  },
})

export const addTopAAction = defineAction({
  name: 'sourcing.research.add_top_a',
  schema: base.extend({ groupId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const top = await opsDb.researchCandidate.findMany({
      where: { runId: input.runId, tradeGroupId: input.groupId, priority: 'a', status: 'verified' },
      orderBy: { createdAt: 'asc' },
      take: 6,
      select: { id: true, name: true },
    })
    if (!top.length) throw new SafeError('No verified A-priority candidate is left to add.')
    const run = await candidateRun(top[0]!.id, input.runId)
    const skipped: string[] = []
    let rfqId: string | null = null
    await opsDb.$transaction(async (tx) => {
      for (const c of top) {
        try {
          rfqId = (await addCandidateToRfq(tx, c.id, { id: ctx.user.id })).rfqId
        } catch (e) {
          if (e instanceof SafeError) skipped.push(c.name)
          else throw e
        }
      }
    })
    if (rfqId) await redraft(rfqId, run.enquiryId, ctx.user.id)
    await bumpCounters([researchLiveKey(run.enquiry.ref)])
    paths(input.enquiryRef, input.runId)
    return { added: top.length - skipped.length, skipped }
  },
})
