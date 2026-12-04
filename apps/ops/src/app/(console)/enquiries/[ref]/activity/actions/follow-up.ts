'use server'

import { CLIENT_STATUSES } from '@indus/ops-core'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { logFollowUp, RESPONSES } from '../../../../../../server/followup/log'
import { pauseFollowUpReminders } from '../../../../../../server/followup/pause'

/**
 * Board 67 (S22-T02): log a follow-up, and pause or resume reminders. The Owner or a Helper; one transaction each
 * (server/followup). The result names where the client's response leads (the PO check, the close dialog).
 */
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const logFollowUpAction = defineAction({
  name: 'followup.log',
  schema: z.object({
    enquiryRef: z.string().regex(/^ENQ-\d{4}-\d{4,}$/),
    enquiryId: z.uuid(),
    quotationId: z.uuid(),
    channel: z.enum(['call', 'email', 'meeting']),
    summary: z.string().trim().min(3, 'Say what the client said.').max(2000),
    clientStatus: z.enum(CLIENT_STATUSES).nullable(),
    probabilityPct: z.number().int().min(0).max(100).nullable(),
    expectedPoAt: date.nullable(),
    nextTouchAt: date.nullable(),
    nextTouchChannel: z.enum(['call', 'email', 'meeting']).nullable(),
    options: z.object({
      pauseReminders: z.boolean(),
      holdPrices: date.nullable(),
      splitQuotation: z.boolean(),
    }),
    response: z.enum(RESPONSES),
    targetPrice: z.number().positive().max(1e12).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ enquiryRef, ...i }, ctx) => {
    const out = await logFollowUp(ctx.user, i)
    revalidatePath(`/enquiries/${enquiryRef}/activity`)
    return out
  },
})

export const pauseFollowUpAction = defineAction({
  name: 'followup.pause',
  schema: z.object({
    enquiryRef: z.string().regex(/^ENQ-\d{4}-\d{4,}$/),
    quotationId: z.uuid(),
    until: date.nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await ctx.withTx((tx) =>
      pauseFollowUpReminders(tx, {
        quotationId: i.quotationId,
        until: i.until ? new Date(`${i.until}T00:00:00Z`) : null,
        actor: ctx.user,
      })
    )
    revalidatePath(`/enquiries/${i.enquiryRef}/activity`)
    return out
  },
})
