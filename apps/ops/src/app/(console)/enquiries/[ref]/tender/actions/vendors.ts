'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { writeAudit } from '../../../../../../lib/audit'
import { defineAction, SafeError } from '../../../../../../lib/define-action'
import { requestAction } from '../../../../../../server/assistant/request'
import {
  decideVendorCheck,
  editApprovedMakes,
} from '../../../../../../server/tenders/approved-makes'
import { opsDbReadEnquiryId } from '../../../../../../server/tenders/lookup'

/** Board 175 actions (S32-T04): a decision on a not-listed offer, a buyer's list by hand, and "Check again". */
const ref = z.string().regex(/^ENQ-\d{4}-\d{3,}$/, 'An enquiry reference, like ENQ-2026-0001')
const revalidate = (r: string) => revalidatePath(`/enquiries/${r}/tender/vendors`)

export const decideVendorCheckAction = defineAction({
  name: 'tenders.vendor_decision',
  schema: z.object({
    enquiryRef: ref,
    checkId: z.uuid(),
    decision: z.enum(['offer_approved_make', 'deviate', 'exclude']),
    justification: z.string().trim().max(1000).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await decideVendorCheck(
      i.checkId,
      i.decision === 'deviate'
        ? { decision: 'deviate', justification: i.justification ?? '' }
        : { decision: i.decision },
      ctx.user
    )
    await ctx.withTx((tx) => writeAudit(tx, ctx.user.id, out.audit))
    revalidate(i.enquiryRef)
    return { relayed: out.relayed }
  },
})

export const editApprovedMakesAction = defineAction({
  name: 'tenders.approved_makes_edit',
  schema: z.object({
    enquiryRef: ref,
    commodity: z.string().trim().min(2).max(80),
    makes: z.array(z.string().trim().min(1).max(80)).max(30),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const enquiryId = await opsDbReadEnquiryId(i.enquiryRef)
    await ctx.withTx(async (tx) => {
      const t = await tx.tender.findUnique({
        where: { enquiryId },
        select: { buyerCompanyId: true },
      })
      if (!t?.buyerCompanyId) throw new SafeError('Set the tender’s buyer first.')
      await writeAudit(
        tx,
        ctx.user.id,
        await editApprovedMakes(tx, t.buyerCompanyId, i.commodity, i.makes)
      )
    })
    revalidate(i.enquiryRef)
    return { done: true }
  },
})

export const checkMakesAgainAction = defineAction({
  name: 'tenders.approved_makes_check',
  schema: z.object({ enquiryRef: ref }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const enquiryId = await opsDbReadEnquiryId(i.enquiryRef)
    const t = await ctx.withTx((tx) =>
      tx.tender.findUnique({ where: { enquiryId }, select: { id: true } })
    )
    if (!t) throw new SafeError('This enquiry is not a tender.')
    await requestAction({
      actionKey: 'approved_makes_check',
      subjectType: 'tender',
      subjectId: t.id,
      enquiryId,
      trigger: 'person',
      origin: 'manual',
      sourceVersion: `manual:${Date.now()}`,
      requestedById: ctx.user.id,
    })
    return { requested: true }
  },
})
