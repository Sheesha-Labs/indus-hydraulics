'use server'

import { revalidatePath } from 'next/cache'
// Registers every Assistant action, so the price ask can be requested from here.
import '../../../../../../server/assistant/actions'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { draftPriceAsk } from '../../../../../../server/sourcing/negotiate'

/**
 * "Ask for better price" from a Compare cell or the coverage panel (S16-T06). Anyone may ask for the draft; a Helper
 * without canSendSupplierMail cannot approve it, so the card waits for the Owner.
 */
export const askBetterPriceAction = defineAction({
  name: 'compare.ask_better_price',
  schema: z.object({
    enquiryRef: z.string().min(1).max(40),
    quoteId: z.uuid(),
    lineIds: z.array(z.uuid()).max(100),
    target: z.string().trim().max(200).optional(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const r = await draftPriceAsk(
      { ref: i.enquiryRef, quoteId: i.quoteId, lineIds: i.lineIds, target: i.target ?? null },
      { id: ctx.user.id }
    )
    revalidatePath(`/enquiries/${i.enquiryRef}/compare`)
    return r
  },
})
