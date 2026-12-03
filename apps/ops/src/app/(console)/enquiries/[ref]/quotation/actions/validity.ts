'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  recordHoldOutcome,
  requestHolds,
  setPerLineValidity,
} from '../../../../../../server/quotation/validity'

/**
 * Board 65 (S23-T05): ask the short suppliers to hold their prices (#23 cards, Draft and ask), print validity per
 * line (the Owner's), and record a supplier's answer. Shorten and send-as-is are S17's quotationStateAction.
 */
const ref = z.string().regex(/^ENQ-\d{4}-\d{4,}$/)

export const askHoldsAction = defineAction({
  name: 'validity.ask_holds',
  schema: z.object({
    enquiryRef: ref,
    quotationId: z.uuid(),
    supplierQuoteIds: z.array(z.uuid()).max(50).optional(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const n = await requestHolds(i.quotationId, {
      ...(i.supplierQuoteIds ? { supplierQuoteIds: i.supplierQuoteIds } : {}),
      requestedById: ctx.user.id,
      trigger: 'person',
    })
    revalidatePath(`/enquiries/${i.enquiryRef}/quotation`)
    return { requested: n }
  },
})

export const perLineValidityAction = defineAction({
  name: 'validity.per_line',
  schema: z.object({ enquiryRef: ref, quotationId: z.uuid(), version: z.number().int().min(0) }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await setPerLineValidity(i.quotationId, i.version, ctx.user)
    revalidatePath(`/enquiries/${i.enquiryRef}/quotation`)
    return null
  },
})

export const recordHoldAction = defineAction({
  name: 'validity.record_hold',
  schema: z.object({
    enquiryRef: ref,
    supplierQuoteId: z.uuid(),
    outcome: z.enum(['extended', 'refused', 'max_validity']),
    until: z.iso.date().nullable(),
    maxDays: z.number().int().min(1).max(365).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await recordHoldOutcome(ctx.user, i)
    revalidatePath(`/enquiries/${i.enquiryRef}/quotation`)
    return null
  },
})
