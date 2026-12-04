'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { closePeriod } from '../../../../../../server/money/month-close'
import { sendMonthPack } from '../../../../../../server/money/month-pack'

/** Board 206 (S27-T05): the month pack to the accountant, then the close; both the Owner's. */
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)

export const sendMonthPackAction = defineAction({
  name: 'money.month_pack.send',
  schema: z.object({ period }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const out = await sendMonthPack(ctx.user, i.period)
    revalidatePath(`/money/close/${i.period}`)
    return out
  },
})

export const closeMonthAction = defineAction({
  name: 'money.month.close',
  schema: z.object({ period }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await closePeriod(ctx.user, i.period)
    revalidatePath(`/money/close/${i.period}`)
    return null
  },
})
