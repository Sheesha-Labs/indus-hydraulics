'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { emitEvent } from '../../../../../../inngest/emit'
import { writeAudit } from '../../../../../../lib/audit'
import { defineAction, SafeError } from '../../../../../../lib/define-action'
import {
  recordAddendum,
  requireBidBond,
  requirePortalRegistration,
} from '../../../../../../server/tenders/addenda'
import { opsDbReadEnquiryId } from '../../../../../../server/tenders/lookup'
import { TENDER_DATES_CHANGED } from '../../../../../../server/tenders/plan'

/** Board 177 actions (S32-T06): an addendum, a bid bond, a portal registration. */
const ref = z.string().regex(/^ENQ-\d{4}-\d{3,}$/, 'An enquiry reference, like ENQ-2026-0001')
const wall = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/)
  .nullable()
const revalidate = (r: string) => revalidatePath(`/enquiries/${r}`, 'layout')

async function tenderOf(enquiryRef: string) {
  const enquiryId = await opsDbReadEnquiryId(enquiryRef)
  return enquiryId
}

export const recordAddendumAction = defineAction({
  name: 'tenders.addendum',
  schema: z.object({
    enquiryRef: ref,
    summary: z.string().trim().min(3).max(500),
    closingMovedTo: wall,
    tqDeadlineMovedTo: wall,
    quantities: z
      .array(z.object({ lineNo: z.number().int().min(1), qty: z.string().trim().min(1).max(20) }))
      .max(50),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const enquiryId = await tenderOf(i.enquiryRef)
    const t = await ctx.withTx((tx) =>
      tx.tender.findUnique({ where: { enquiryId }, select: { id: true } })
    )
    if (!t) throw new SafeError('This enquiry is not a tender.')
    const r = await recordAddendum(
      t.id,
      {
        receivedAt: new Date(),
        summary: i.summary,
        closingMovedTo: i.closingMovedTo,
        tqDeadlineMovedTo: i.tqDeadlineMovedTo,
        quantities: i.quantities,
        documentId: null,
      },
      ctx.user
    )
    await ctx.withTx((tx) => writeAudit(tx, ctx.user.id, r.audit))
    if (i.closingMovedTo || i.tqDeadlineMovedTo)
      await emitEvent({
        name: TENDER_DATES_CHANGED,
        id: `tender-addendum:${t.id}:${r.addendumNo}`,
        data: { tenderId: t.id, enquiryId, replyByChanges: r.replyByChanges },
      })
    revalidate(i.enquiryRef)
    return { no: r.addendumNo, sentence: r.sentence }
  },
})

export const requireBidBondAction = defineAction({
  name: 'tenders.bid_bond',
  schema: z.object({
    enquiryRef: ref,
    pct: z
      .string()
      .regex(/^\d+(\.\d{1,2})?$/)
      .nullable(),
    amount: z
      .string()
      .regex(/^\d+(\.\d{1,2})?$/)
      .nullable(),
    currency: z.string().length(3).nullable(),
    bank: z.string().trim().max(120).nullable(),
    validDays: z.number().int().min(1).max(730).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const enquiryId = await tenderOf(i.enquiryRef)
    const t = await ctx.withTx((tx) =>
      tx.tender.findUnique({ where: { enquiryId }, select: { id: true } })
    )
    if (!t) throw new SafeError('This enquiry is not a tender.')
    const audit = await requireBidBond(t.id, i, ctx.user)
    await ctx.withTx((tx) => writeAudit(tx, ctx.user.id, audit))
    revalidate(i.enquiryRef)
    return { done: true }
  },
})

export const requirePortalRegistrationAction = defineAction({
  name: 'tenders.portal_registration',
  schema: z.object({ enquiryRef: ref }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const enquiryId = await tenderOf(i.enquiryRef)
    const t = await ctx.withTx((tx) =>
      tx.tender.findUnique({ where: { enquiryId }, select: { id: true } })
    )
    if (!t) throw new SafeError('This enquiry is not a tender.')
    const audit = await requirePortalRegistration(t.id, ctx.user)
    await ctx.withTx((tx) => writeAudit(tx, ctx.user.id, audit))
    revalidate(i.enquiryRef)
    return { done: true }
  },
})
