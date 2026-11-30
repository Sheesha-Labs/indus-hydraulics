'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction, SafeError } from '../../../../../../lib/define-action'
import { requestAction } from '../../../../../../server/assistant/request'
import {
  answerAsIndus,
  bundleVersion,
  openQuestionIds,
  setQuestionRouting,
} from '../../../../../../server/sourcing/supplier-questions'
import { answeredQuestionIds, prepareShare } from '../../../../../../server/sourcing/answers'

/**
 * Board 64 · questions from suppliers (S14-T05): the routing toggles (Owner and Helper, saved against the value the
 * person saw), "Answer from Indus" (the Owner, or a Helper who may send supplier mail; the share back then asks in
 * Review), and "Relay to client" (asks for the bundled relay card now).
 */
const routing = z.object({
  answerFromEnquiry: z.boolean(),
  waitForClient: z.boolean(),
  shareWithAllOnLine: z.boolean(),
})
const ids = { enquiryId: z.uuid(), enquiryRef: z.string().min(1).max(40) }
const refresh = (ref: string) => {
  revalidatePath(`/enquiries/${ref}/questions`)
  revalidatePath('/review')
}

export const setQuestionRoutingAction = defineAction({
  name: 'enquiry.questions.routing',
  schema: z.object({ ...ids, expected: routing, next: routing }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const out = await setQuestionRouting({ ...input, userId: ctx.user.id })
    refresh(input.enquiryRef)
    return out
  },
})

export const answerFromIndusAction = defineAction({
  name: 'enquiry.questions.answer',
  schema: z.object({
    ...ids,
    questionId: z.uuid(),
    text: z.string().trim().min(2, 'Write the answer.').max(2_000),
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    if (ctx.user.role !== 'owner' && !ctx.user.canSendSupplierMail)
      throw new SafeError('Only someone who may write to suppliers can answer here.')
    await answerAsIndus({ ...input, userId: ctx.user.id })
    const ids = await answeredQuestionIds(input.enquiryId)
    const prep = await prepareShare(input.enquiryId, ids)
    const sourceVersion = `share:${prep.version}`
    await requestAction({
      actionKey: 'share_client_answers',
      subjectType: 'enquiry',
      subjectId: input.enquiryId,
      enquiryId: input.enquiryId,
      trigger: 'person',
      origin: 'live',
      sourceVersion,
      requestedById: ctx.user.id,
    })
    refresh(input.enquiryRef)
    return { asked: true }
  },
})

export const relayNowAction = defineAction({
  name: 'enquiry.questions.relay',
  schema: z.object(ids),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const open = await openQuestionIds(input.enquiryId)
    if (!open.length) throw new SafeError('No supplier question is waiting to go to the client.')
    await requestAction({
      actionKey: 'relay_supplier_questions',
      subjectType: 'enquiry',
      subjectId: input.enquiryId,
      enquiryId: input.enquiryId,
      trigger: 'person',
      origin: 'live',
      sourceVersion: bundleVersion('relay', open),
      requestedById: ctx.user.id,
    })
    refresh(input.enquiryRef)
    return { questions: open.length }
  },
})
