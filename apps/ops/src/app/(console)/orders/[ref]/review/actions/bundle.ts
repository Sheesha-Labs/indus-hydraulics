'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { approveBundle } from '../../../../../../server/orders/bundle'

/** Board 194 "Approve all n remaining" (the Owner's; supplier POs stay one by one). */
export const approveBundleAction = defineAction({
  name: 'order.approve_bundle',
  schema: z.object({ orderRef: z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/), orderId: z.uuid() }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const out = await approveBundle(i.orderId, {
      id: ctx.user.id,
      initials: ctx.user.initials,
      role: ctx.user.role,
      canSendSupplierMail: ctx.user.canSendSupplierMail,
      canSeeMargins: ctx.user.canSeeMargins,
    })
    revalidatePath(`/orders/${i.orderRef}/review`)
    revalidatePath('/review')
    return out
  },
})
