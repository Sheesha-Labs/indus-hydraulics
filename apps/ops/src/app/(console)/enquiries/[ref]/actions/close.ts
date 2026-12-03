'use server'

import { LOST_REASONS } from '@indus/ops-core'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../lib/define-action'
import { closeEnquiryLost, closeForm } from '../../../../../server/enquiry/close'

/** Board 29 (S22-T05): the close dialog's read, and close as lost. Won goes through the PO check (po-check.ts). */
const ref = z.string().regex(/^ENQ-\d{4}-\d{4,}$/)

export const closeFormAction = defineAction({
  name: 'enquiry.close_form',
  schema: z.object({ enquiryRef: ref }),
  roles: ['owner', 'helper'],
  readOnlySafe: true,
  handler: async (i, ctx) =>
    closeForm(i.enquiryRef, { canSeeMargins: ctx.user.role === 'owner' || ctx.user.canSeeMargins }),
})

export const closeEnquiryLostAction = defineAction({
  name: 'enquiry.close_lost',
  schema: z.object({
    enquiryRef: ref,
    enquiryId: z.uuid(),
    reason: z.enum(LOST_REASONS),
    note: z.string().trim().max(500).nullable(),
    winningPrice: z.number().positive().max(1e12).nullable(),
    winningCcy: z.string().length(3).nullable(),
    lostToName: z.string().trim().max(120).nullable(),
    supplierFlags: z
      .array(
        z.object({
          companyId: z.uuid(),
          tradeId: z.uuid().nullable(),
          name: z.string().max(200),
          trade: z.string().max(120).nullable(),
        })
      )
      .max(20),
    lesson: z.string().trim().max(1000).nullable(),
    notifySuppliers: z.boolean(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ enquiryRef, ...i }, ctx) => {
    const out = await closeEnquiryLost(ctx.user, i)
    revalidatePath(`/enquiries/${enquiryRef}`)
    return out
  },
})
