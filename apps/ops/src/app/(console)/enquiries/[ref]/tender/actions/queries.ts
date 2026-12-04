'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { writeAudit } from '../../../../../../lib/audit'
import { defineAction, SafeError } from '../../../../../../lib/define-action'
import { opsDbReadEnquiryId } from '../../../../../../server/tenders/lookup'
import {
  createTq,
  logTqCopied,
  markTqPosted,
  recordTqAnswer,
  requestTqDraft,
  setTqBuyerText,
} from '../../../../../../server/tenders/queries'

/**
 * Board 174 actions (S32-T03): a new TQ (ours or from the buyer; numbered in its transaction, then the buyer's text
 * is drafted), Copy text recorded, Mark posted, the buyer's text written by hand, and the answer with its effect.
 */
const ref = z.string().regex(/^ENQ-\d{4}-\d{3,}$/, 'An enquiry reference, like ENQ-2026-0001')
const revalidate = (r: string) => revalidatePath(`/enquiries/${r}/tender/queries`)

async function tenderOf(enquiryRef: string) {
  const enquiryId = await opsDbReadEnquiryId(enquiryRef)
  return enquiryId
}

export const createTqAction = defineAction({
  name: 'tenders.tq_create',
  schema: z.object({
    enquiryRef: ref,
    origin: z.enum(['ours', 'buyer']),
    lineId: z.uuid().nullable(),
    question: z.string().trim().min(5, 'Write the question').max(2000),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const enquiryId = await tenderOf(i.enquiryRef)
    const tq = await ctx.withTx(async (tx) => {
      const t = await tx.tender.findUnique({ where: { enquiryId }, select: { id: true } })
      if (!t) throw new SafeError('This enquiry is not a tender.')
      return createTq(
        tx,
        t.id,
        { origin: i.origin, question: i.question, lineId: i.lineId },
        { kind: 'user', id: ctx.user.id }
      )
    })
    if (i.origin === 'ours') await requestTqDraft(enquiryId, tq.id)
    revalidate(i.enquiryRef)
    return { ref: tq.ref }
  },
})

export const logTqCopiedAction = defineAction({
  name: 'tenders.tq_copied',
  schema: z.object({ enquiryRef: ref, tqId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await ctx.withTx((tx) => logTqCopied(tx, i.tqId))
    return { done: true }
  },
})

export const markTqPostedAction = defineAction({
  name: 'tenders.tq_posted',
  schema: z.object({ enquiryRef: ref, tqId: z.uuid(), version: z.number().int().min(0) }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await ctx.withTx(async (tx) =>
      writeAudit(
        tx,
        ctx.user.id,
        await markTqPosted(tx, i.tqId, { postedAt: new Date(), version: i.version }, ctx.user)
      )
    )
    revalidate(i.enquiryRef)
    return { done: true }
  },
})

export const setTqTextAction = defineAction({
  name: 'tenders.tq_text',
  schema: z.object({
    enquiryRef: ref,
    tqId: z.uuid(),
    version: z.number().int().min(0),
    text: z.string().trim().min(5).max(900),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await ctx.withTx(async (tx) =>
      writeAudit(tx, ctx.user.id, await setTqBuyerText(tx, i.tqId, i.text, i.version))
    )
    revalidate(i.enquiryRef)
    return { done: true }
  },
})

export const recordTqAnswerAction = defineAction({
  name: 'tenders.tq_answer',
  schema: z.object({
    enquiryRef: ref,
    tqId: z.uuid(),
    version: z.number().int().min(0),
    answer: z.string().trim().min(2).max(2000),
    effect: z.enum(['none', 'spec', 'equivalents', 'quantity']),
    value: z.string().trim().max(500).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    if ((i.effect === 'spec' || i.effect === 'quantity') && !i.value)
      throw new SafeError(i.effect === 'spec' ? 'Write the new spec.' : 'Write the new quantity.')
    if (i.effect === 'quantity' && !/^\d+(\.\d+)?$/.test(i.value ?? ''))
      throw new SafeError('Write the quantity as a number.')
    const out = await recordTqAnswer(
      i.tqId,
      {
        answer: i.answer,
        answeredAt: new Date(),
        version: i.version,
        effect: {
          ...(i.effect === 'spec' ? { lineSpec: i.value } : {}),
          ...(i.effect === 'equivalents' ? { equivalentsAllowed: true } : {}),
          ...(i.effect === 'quantity' ? { quantity: i.value } : {}),
        },
      },
      ctx.user
    )
    await ctx.withTx((tx) => writeAudit(tx, ctx.user.id, out.audit))
    revalidate(i.enquiryRef)
    return { relayed: out.relayed }
  },
})
