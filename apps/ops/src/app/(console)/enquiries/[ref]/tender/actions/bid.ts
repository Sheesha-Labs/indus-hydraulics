'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { emitEvent } from '../../../../../../inngest/emit'
import { writeAudit } from '../../../../../../lib/audit'
import { defineAction, SafeError } from '../../../../../../lib/define-action'
import {
  BID_PACK_BUILD_REQUESTED,
  markItemNotApplicable,
} from '../../../../../../server/tenders/bid-pack'
import { opsDbReadEnquiryId } from '../../../../../../server/tenders/lookup'
import {
  downloadBidPack,
  recordSubmission,
  resolveClosingAlert,
  setTenderOutcome,
} from '../../../../../../server/tenders/submission'

/**
 * Board 176 actions (S32-T05): build the pack (the job does the work), download it under the incomplete-pack rule,
 * mark an item not needed, record the submission (Owner) and the outcome (Owner for award, loss and withdrawal).
 */
const ref = z.string().regex(/^ENQ-\d{4}-\d{3,}$/, 'An enquiry reference, like ENQ-2026-0001')
const revalidate = (r: string) => revalidatePath(`/enquiries/${r}`, 'layout')

export const buildBidPackAction = defineAction({
  name: 'tenders.bidpack_build',
  schema: z.object({ enquiryRef: ref }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const enquiryId = await opsDbReadEnquiryId(i.enquiryRef)
    const t = await ctx.withTx((tx) =>
      tx.tender.findUnique({ where: { enquiryId }, select: { id: true, status: true } })
    )
    if (!t) throw new SafeError('This enquiry is not a tender.')
    if (t.status !== 'preparing')
      throw new SafeError('The pack of a submitted tender stays as it was.')
    const ok = await emitEvent({
      name: BID_PACK_BUILD_REQUESTED,
      id: `bidpack:${t.id}:${Date.now()}`,
      data: { tenderId: t.id, requestedById: ctx.user.id },
    })
    if (!ok) throw new SafeError('The build could not be queued; try again.')
    revalidate(i.enquiryRef)
    return { queued: true }
  },
})

export const downloadBidPackAction = defineAction({
  name: 'tenders.bidpack_download',
  schema: z.object({ enquiryRef: ref, which: z.enum(['pdf', 'zip']), confirm: z.boolean() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const enquiryId = await opsDbReadEnquiryId(i.enquiryRef)
    const t = await ctx.withTx((tx) =>
      tx.tender.findUnique({ where: { enquiryId }, select: { id: true } })
    )
    if (!t) throw new SafeError('This enquiry is not a tender.')
    const r = await downloadBidPack(t.id, i.which, i.confirm)
    if (r.url)
      await ctx.withTx((tx) =>
        writeAudit(tx, ctx.user.id, {
          subjectType: 'enquiry',
          subjectId: enquiryId,
          enquiryId,
          kind: 'documents',
          field: 'tender.bid_pack.download',
          note: `Downloaded bid pack v${r.version} (${i.which === 'pdf' ? 'merged PDF' : 'ZIP'})${i.confirm ? ' with gaps' : ''}`,
        })
      )
    return r
  },
})

export const markBidItemNaAction = defineAction({
  name: 'tenders.bidpack_item_na',
  schema: z.object({ enquiryRef: ref, itemId: z.uuid(), note: z.string().trim().min(3).max(300) }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await ctx.withTx(async (tx) =>
      writeAudit(tx, ctx.user.id, await markItemNotApplicable(tx, i.itemId, i.note))
    )
    revalidate(i.enquiryRef)
    return { done: true }
  },
})

export const recordSubmissionAction = defineAction({
  name: 'tenders.submission',
  schema: z.object({
    enquiryRef: ref,
    method: z.enum(['email', 'portal', 'hand_delivery']),
    submittedAt: z.iso.datetime({ offset: true }),
    receiptRef: z.string().trim().max(120).nullable(),
    receiptFileId: z.uuid().nullable(),
    version: z.number().int().min(0),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const enquiryId = await opsDbReadEnquiryId(i.enquiryRef)
    const t = await ctx.withTx((tx) =>
      tx.tender.findUnique({ where: { enquiryId }, select: { id: true } })
    )
    if (!t) throw new SafeError('This enquiry is not a tender.')
    const audit = await recordSubmission(
      t.id,
      {
        method: i.method,
        submittedAt: new Date(i.submittedAt),
        receiptRef: i.receiptRef,
        receiptFileId: i.receiptFileId,
        version: i.version,
      },
      ctx.user
    )
    await ctx.withTx((tx) => writeAudit(tx, ctx.user.id, audit))
    await resolveClosingAlert(t.id)
    revalidate(i.enquiryRef)
    return { done: true }
  },
})

export const setTenderOutcomeAction = defineAction({
  name: 'tenders.outcome',
  schema: z.object({
    enquiryRef: ref,
    status: z.enum([
      'under_evaluation',
      'clarification_requested',
      'awarded',
      'not_awarded',
      'withdrawn',
    ]),
    note: z.string().trim().max(500).nullable(),
    awardPoRef: z.string().trim().max(80).nullable(),
    lostReason: z
      .enum([
        'price',
        'lead_time',
        'specification',
        'went_direct_to_oem',
        'no_decision',
        'cancelled',
        'other',
      ])
      .nullable(),
    winningPrice: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,4})?$/)
      .nullable(),
    winningCurrency: z.string().length(3).nullable(),
    version: z.number().int().min(0),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const enquiryId = await opsDbReadEnquiryId(i.enquiryRef)
    const t = await ctx.withTx((tx) =>
      tx.tender.findUnique({ where: { enquiryId }, select: { id: true } })
    )
    if (!t) throw new SafeError('This enquiry is not a tender.')
    const audit = await setTenderOutcome(t.id, { ...i }, ctx.user)
    await ctx.withTx((tx) => writeAudit(tx, ctx.user.id, audit))
    revalidate(i.enquiryRef)
    return { done: true }
  },
})
