'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  markReceivedManually,
  remindNow,
  setHoldPos,
} from '../../../../../../server/orders/advance'

/** Board 40 (S24-T03): send a reminder now (#27, Draft and ask), record a receipt by hand, the PO hold. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)

export const remindNowAction = defineAction({
  name: 'advance.remind_now',
  schema: z.object({ orderRef: ref, orderId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await remindNow(i.orderId, ctx.user.id)
    revalidatePath(`/orders/${i.orderRef}/advance`)
    return null
  },
})

export const markReceivedAction = defineAction({
  name: 'advance.mark_received',
  schema: z.object({
    orderRef: ref,
    orderId: z.uuid(),
    amount: z.number().positive().max(1e10),
    receivedOn: z.iso.date(),
    reference: z.string().trim().min(1).max(120),
    reason: z.string().trim().min(3).max(200),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await markReceivedManually(ctx.user, i)
    revalidatePath(`/orders/${i.orderRef}`, 'layout')
    return out
  },
})

export const holdPosAction = defineAction({
  name: 'advance.hold_pos',
  schema: z.object({ orderRef: ref, orderId: z.uuid(), hold: z.boolean() }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await setHoldPos(ctx.user, i.orderId, i.hold)
    revalidatePath(`/orders/${i.orderRef}/advance`)
    return null
  },
})
