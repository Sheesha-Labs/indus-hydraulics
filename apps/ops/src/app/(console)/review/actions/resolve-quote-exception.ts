'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../lib/define-action'
import { applyOption } from '../../../../server/quotes/resolve-exception'

/**
 * Board 143 (S15-T05): apply one option to one quote exception. Owner and Helper; an option that changes a price,
 * a quantity or a currency is refused for a Helper by the server (applyOption), whatever the card shows. The
 * resolver runs its own transaction, so this action is not wrapped in one.
 */
export const resolveQuoteExceptionAction = defineAction({
  name: 'quotes.resolve_exception',
  schema: z.object({
    exceptionId: z.uuid(),
    optionId: z.string().min(1).max(80),
    reason: z.string().trim().max(200).optional(),
    currency: z.string().trim().max(10).optional(),
    enquiryRef: z.string().min(1).max(40),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const r = await applyOption(
      i.exceptionId,
      i.optionId,
      { id: ctx.user.id, role: ctx.user.role },
      {
        ...(i.reason ? { reason: i.reason } : {}),
        ...(i.currency ? { currency: i.currency } : {}),
      }
    )
    revalidatePath(`/review/quotes/${i.enquiryRef}`)
    revalidatePath(`/enquiries/${i.enquiryRef}/compare`, 'layout')
    revalidatePath('/review')
    return r
  },
})
