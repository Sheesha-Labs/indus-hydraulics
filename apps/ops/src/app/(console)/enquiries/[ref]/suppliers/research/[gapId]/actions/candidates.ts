'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../../../lib/define-action'
import {
  addAndKeep,
  addToRfq,
  addTopA,
  keepSeparate,
  mergeCandidates,
  retryUnreachable,
  setNotSuitable,
  websiteFormText,
  widenToEquivalents,
} from '../../../../../../../../server/sourcing/research-candidates'
import '../../../../../../../../server/assistant/actions'

/**
 * Board 124 and the 127 states (S13-T05/T06): two clicks put a candidate on its group's RFQ as a Contact-only
 * supplier with verified contacts only ("Add to this RFQ" adds a draft recipient marked first contact and redrafts
 * the RFQ; the send card then always asks). The work is in server/sourcing/research-candidates.ts.
 */
const base = z.object({ runId: z.uuid(), enquiryRef: z.string().min(1).max(40) })
const one = base.extend({ candidateId: z.uuid() })
const paths = (ref: string, runId: string) => {
  revalidatePath(`/enquiries/${ref}/suppliers/research/${runId}`)
  revalidatePath(`/enquiries/${ref}/suppliers`)
  revalidatePath(`/enquiries/${ref}/rfqs`)
}

export const addToRfqAction = defineAction({
  name: 'sourcing.research.add_to_rfq',
  schema: one,
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const r = await addToRfq(input.runId, input.candidateId, ctx.user.id)
    paths(input.enquiryRef, input.runId)
    return r
  },
})

export const addAndKeepAction = defineAction({
  name: 'sourcing.research.add_and_keep',
  schema: one,
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const r = await addAndKeep(input.runId, input.candidateId, ctx.user.id)
    paths(input.enquiryRef, input.runId)
    return r
  },
})

export const notSuitableAction = defineAction({
  name: 'sourcing.research.not_suitable',
  schema: one.extend({ reason: z.string().trim().min(3, 'Say why in a few words.').max(200) }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    await setNotSuitable(input.runId, input.candidateId, input.reason, ctx.user.id)
    paths(input.enquiryRef, input.runId)
    return { done: true }
  },
})

export const addTopAAction = defineAction({
  name: 'sourcing.research.add_top_a',
  schema: base.extend({ groupId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const r = await addTopA(input.runId, input.groupId, ctx.user.id)
    paths(input.enquiryRef, input.runId)
    return r
  },
})

export const mergeCandidatesAction = defineAction({
  name: 'sourcing.research.merge_candidates',
  schema: base.extend({ keepId: z.uuid(), dropId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    await mergeCandidates(input.runId, input.keepId, input.dropId, ctx.user.id)
    paths(input.enquiryRef, input.runId)
    return { merged: true }
  },
})

export const keepSeparateAction = defineAction({
  name: 'sourcing.research.keep_separate',
  schema: base.extend({ aId: z.uuid(), bId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input) => {
    await keepSeparate(input.runId, input.aId, input.bId)
    paths(input.enquiryRef, input.runId)
    return { kept: true }
  },
})

export const websiteFormTextAction = defineAction({
  name: 'sourcing.research.website_form_text',
  schema: one,
  roles: ['owner', 'helper'],
  handler: async (input) => ({ text: await websiteFormText(input.runId, input.candidateId) }),
})

export const retryUnreachableAction = defineAction({
  name: 'sourcing.research.retry_unreachable',
  schema: base.extend({ ids: z.array(z.uuid()).min(1).max(5) }),
  roles: ['owner', 'helper'],
  handler: async (input) => {
    const verified = await retryUnreachable(input.runId, input.ids)
    paths(input.enquiryRef, input.runId)
    return { verified }
  },
})

export const widenEquivalentsAction = defineAction({
  name: 'sourcing.research.widen_equivalents',
  schema: base.extend({ groupId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input) => ({ asked: await widenToEquivalents(input.runId, input.groupId) }),
})
