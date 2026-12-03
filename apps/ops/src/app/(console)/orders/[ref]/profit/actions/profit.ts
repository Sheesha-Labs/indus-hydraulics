'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { COST_KINDS } from '@indus/ops-core'
import { defineAction } from '../../../../../../lib/define-action'
import { bookCost, closeOrderWhenPaid } from '../../../../../../server/orders/profit'

/** Board 73 (S26-T04): book a cost; close a paid order (the Owner's). */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)

export const bookCostAction = defineAction({
  name: 'profit.book_cost',
  schema: z.object({
    orderRef: ref,
    kind: z.enum(COST_KINDS),
    amount: z.string().regex(/^\d+(?:\.\d{1,4})?$/),
    currency: z.string().regex(/^[A-Za-z]{3}$/),
    note: z.string().trim().min(3).max(300),
  }),
  roles: ['owner', 'helper'],
  flags: ['canSeeMargins'],
  handler: async (i, ctx) => {
    await bookCost(ctx.user, i)
    revalidatePath(`/orders/${i.orderRef}/profit`)
    return null
  },
})

export const closeOrderAction = defineAction({
  name: 'profit.close',
  schema: z.object({ orderRef: ref }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await closeOrderWhenPaid(ctx.user, ctx.user, i.orderRef)
    revalidatePath(`/orders/${i.orderRef}/profit`)
    return null
  },
})
