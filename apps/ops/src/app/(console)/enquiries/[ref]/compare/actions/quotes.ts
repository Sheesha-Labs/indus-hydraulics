'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { confirmQuote, rejectQuote, remapLine } from '../../../../../../server/quotes/manage'

/**
 * Board 142 (S15-T04): confirm a captured quote, fix a line's mapping, or reject a reply that is not a quote.
 * Never an input for a price, quantity or term: captured values are mapped, converted or questioned, not retyped.
 * Each server function runs its own transaction (a confirm of a confirmed quote is a no-op), so none is wrapped.
 */
const ids = { enquiryRef: z.string().min(1).max(40) }

export const confirmQuoteAction = defineAction({
  name: 'quotes.confirm',
  schema: z.object({ quoteId: z.uuid(), ...ids }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await confirmQuote(i.quoteId, { id: ctx.user.id, role: ctx.user.role })
    revalidatePath(`/enquiries/${i.enquiryRef}/compare`, 'layout')
    return null
  },
})

export const remapLineAction = defineAction({
  name: 'quotes.remap_line',
  schema: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('line'),
      quoteLineId: z.uuid(),
      enquiryLineId: z.uuid(),
      alternative: z.boolean().optional(),
      ...ids,
    }),
    z.object({ kind: z.literal('not_quoted'), quoteLineId: z.uuid(), ...ids }),
  ]),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await remapLine(
      i.quoteLineId,
      i.kind === 'line'
        ? {
            kind: 'line',
            enquiryLineId: i.enquiryLineId,
            ...(i.alternative !== undefined ? { alternative: i.alternative } : {}),
          }
        : { kind: 'not_quoted' },
      { id: ctx.user.id, role: ctx.user.role }
    )
    revalidatePath(`/enquiries/${i.enquiryRef}/compare`, 'layout')
    return null
  },
})

export const rejectQuoteAction = defineAction({
  name: 'quotes.reject',
  schema: z.object({
    quoteId: z.uuid(),
    reason: z.string().trim().min(3, 'Say why.').max(200),
    ...ids,
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await rejectQuote(i.quoteId, i.reason, { id: ctx.user.id, role: ctx.user.role })
    revalidatePath(`/enquiries/${i.enquiryRef}/compare`, 'layout')
    return null
  },
})
