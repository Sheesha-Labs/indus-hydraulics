'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { requestOrderAck } from '../../../../../../server/orders/request'
import { changeOrderTerm } from '../../../../../../server/orders/terms'

/** Board 38 (S24-T02): change a term for this order (logged, the preset untouched); draft the acknowledgement. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)

export const changeTermAction = defineAction({
  name: 'order.term',
  schema: z.object({
    orderRef: ref,
    orderId: z.uuid(),
    category: z.string().min(1).max(60),
    text: z.string().trim().min(3).max(1200),
    reason: z.string().trim().min(3).max(300),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await changeOrderTerm(ctx.user, i)
    revalidatePath(`/orders/${i.orderRef}/confirmation`)
    return null
  },
})

export const requestAckAction = defineAction({
  name: 'order.request_ack',
  schema: z.object({ orderRef: ref, orderId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await requestOrderAck(i.orderId, ctx.user.id)
    revalidatePath(`/orders/${i.orderRef}/confirmation`)
    return null
  },
})
