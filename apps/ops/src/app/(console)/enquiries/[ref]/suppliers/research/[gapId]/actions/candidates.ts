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
import {
  buildGroupBriefs,
  requestEquivalentsQuestions,
  researchLiveKey,
  verifyCandidate,
} from '../../../../../../../../server/sourcing/research'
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

// ── Board 127 states (S13-T06) ───────────────────────────────────────────────────────────────────

/** "Same supplier, two names": the first keeps its name; contacts and evidence are combined; the other is set aside. */
export const mergeCandidatesAction = defineAction({
  name: 'sourcing.research.merge_candidates',
  schema: base.extend({ keepId: z.uuid(), dropId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const run = await candidateRun(input.keepId, input.runId)
    await opsDb.$transaction(async (tx) => {
      const [keep, drop] = await Promise.all(
        [input.keepId, input.dropId].map((id) =>
          tx.researchCandidate.findUniqueOrThrow({
            where: { id },
            select: { name: true, contacts: true, evidence: true, sourceUrls: true, status: true },
          })
        )
      )
      if (keep!.status === 'rejected' || drop!.status === 'rejected')
        throw new SafeError('One of these was already set aside.')
      const contacts = [...((keep!.contacts ?? []) as Array<{ value: string }>)]
      for (const c of (drop!.contacts ?? []) as Array<{ value: string }>)
        if (!contacts.some((x) => x.value.toLowerCase() === c.value.toLowerCase())) contacts.push(c)
      const evidence = [
        ...((keep!.evidence ?? []) as unknown[]),
        ...((drop!.evidence ?? []) as unknown[]),
      ]
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: ctx.user.id },
          enquiryId: run.enquiryId,
          subjectType: 'research_run',
          subjectId: input.runId,
          changes: [
            {
              field: 'candidate',
              before: drop!.name,
              after: `merged into ${keep!.name}`,
              kind: 'decision',
            },
          ],
        },
        async (t) => {
          await t.researchCandidate.update({
            where: { id: input.keepId },
            data: {
              contacts: contacts as never,
              evidence: evidence as never,
              sourceUrls: [...new Set([...keep!.sourceUrls, ...drop!.sourceUrls])],
            },
          })
          await t.researchCandidate.update({
            where: { id: input.dropId },
            data: {
              status: 'rejected',
              reason: `Merged into ${keep!.name}`,
              decidedById: ctx.user.id,
            },
          })
        }
      )
    })
    paths(input.enquiryRef, input.runId)
    return { merged: true }
  },
})

export const keepSeparateAction = defineAction({
  name: 'sourcing.research.keep_separate',
  schema: base.extend({ aId: z.uuid(), bId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input) => {
    await candidateRun(input.aId, input.runId)
    const a = await opsDb.researchCandidate.findUniqueOrThrow({
      where: { id: input.aId },
      select: { facts: true },
    })
    const facts = (a.facts ?? {}) as { keepSeparate?: string[] }
    await opsDb.researchCandidate.update({
      where: { id: input.aId },
      data: {
        facts: { ...facts, keepSeparate: [...new Set([...(facts.keepSeparate ?? []), input.bId])] },
      },
    })
    paths(input.enquiryRef, input.runId)
    return { kept: true }
  },
})

/**
 * "Send via website form ↗": copy-only text from the group's brief (identifier-checked like every brief), for a
 * person to paste into the supplier's contact form. Ops never fills or submits a form.
 */
export const websiteFormTextAction = defineAction({
  name: 'sourcing.research.website_form_text',
  schema: one,
  roles: ['owner', 'helper'],
  handler: async (input) => {
    const run = await candidateRun(input.candidateId, input.runId)
    const c = await opsDb.researchCandidate.findUniqueOrThrow({
      where: { id: input.candidateId },
      select: { tradeGroupId: true },
    })
    if (!c.tradeGroupId) throw new SafeError('This candidate has no group.')
    const [brief] = await buildGroupBriefs(run.enquiryId, [c.tradeGroupId])
    const parts = brief!.briefText
      .split('\n')
      .filter(
        (l) => l.startsWith('- ') || l.startsWith('Equivalents') || l.startsWith('Do not offer')
      )
    const text = [
      'Hello,',
      '',
      'We are an industrial and oilfield equipment supplier based in Dubai, UAE. Please quote the following for delivery to Dubai:',
      ...parts,
      '',
      'Please include the unit price, lead time, price validity and country of origin, and reply by email.',
      '',
      'Thank you.',
    ].join('\n')
    return { text }
  },
})

/** "Retry later" for sites that did not respond: re-verify them now (Ops never bypasses robots.txt). */
export const retryUnreachableAction = defineAction({
  name: 'sourcing.research.retry_unreachable',
  schema: base.extend({ ids: z.array(z.uuid()).min(1).max(5) }),
  roles: ['owner', 'helper'],
  handler: async (input) => {
    await candidateRun(input.ids[0]!, input.runId)
    await opsDb.researchCandidate.updateMany({
      where: {
        id: { in: input.ids },
        runId: input.runId,
        status: { in: ['directory_only', 'marketplace_only', 'verified'] },
      },
      data: { status: 'found' },
    })
    let ok = 0
    for (const id of input.ids) if ((await verifyCandidate(id)) === 'verified') ok++
    paths(input.enquiryRef, input.runId)
    return { verified: ok }
  },
})

/** "Widen to equivalents": ask the equivalents question (board 125) for the group's lines. */
export const widenEquivalentsAction = defineAction({
  name: 'sourcing.research.widen_equivalents',
  schema: base.extend({ groupId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input) => {
    const run = await opsDb.researchRun.findUniqueOrThrow({
      where: { id: input.runId },
      select: { enquiryId: true },
    })
    const n = await requestEquivalentsQuestions(run.enquiryId, [input.groupId])
    if (!n) throw new SafeError('Every line here already has an equivalents decision.')
    return { asked: n }
  },
})
