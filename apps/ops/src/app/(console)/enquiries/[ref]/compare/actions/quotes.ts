'use server'

import { revalidatePath } from 'next/cache'
// Registers every Assistant action, so a request from here (#18 after a confirm, #7 for a deviation) finds it.
import '../../../../../../server/assistant/actions'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  confirmQuote,
  rejectQuote,
  remapLine,
  setPromisedDate,
} from '../../../../../../server/quotes/manage'
import { keepV1Prices, rebuildFromV2 } from '../../../../../../server/quotes/revision'
import {
  confirmManualUpload,
  createManualSlot,
  pasteManualPrices,
} from '../../../../../../server/quotes/manual-upload'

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

/** Board 145 (S15-T06, Owner): re-point selections and draft quotation lines from v1 to v2 for repricing. */
export const rebuildFromV2Action = defineAction({
  name: 'quotes.rebuild_from_v2',
  schema: z.object({ quoteId: z.uuid(), ...ids }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const r = await rebuildFromV2(i.quoteId, { id: ctx.user.id, role: ctx.user.role })
    revalidatePath(`/enquiries/${i.enquiryRef}/compare`, 'layout')
    return r
  },
})

/** Board 145 (S15-T06, Owner): keep v1's prices, with a reason; the flags clear. */
export const keepV1PricesAction = defineAction({
  name: 'quotes.keep_v1_prices',
  schema: z.object({
    quoteId: z.uuid(),
    reason: z.string().trim().min(5, 'Say why.').max(200),
    ...ids,
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await keepV1Prices(i.quoteId, i.reason, { id: ctx.user.id, role: ctx.user.role })
    revalidatePath(`/enquiries/${i.enquiryRef}/compare`, 'layout')
    return null
  },
})

/** Board 144 (S15-T06): the promised date for lines to follow, when the supplier's text gives none. */
export const setPromisedDateAction = defineAction({
  name: 'quotes.set_promised_date',
  schema: z.object({ recipientId: z.uuid(), date: z.iso.date('Use a date.'), ...ids }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await setPromisedDate(i.recipientId, i.date, { id: ctx.user.id, role: ctx.user.role })
    revalidatePath(`/enquiries/${i.enquiryRef}/compare`, 'layout')
    return null
  },
})

/** Board 147 manual path (S15-T06): a signed upload URL for a quote handed over or sent on WhatsApp. */
export const createManualSlotAction = defineAction({
  name: 'quotes.manual_slot',
  schema: z.object({
    recipientId: z.uuid(),
    name: z.string().min(1).max(200),
    size: z.number().int().positive(),
    ...ids,
  }),
  roles: ['owner', 'helper'],
  handler: async (i) => createManualSlot(i.recipientId, { name: i.name, size: i.size }),
})

/** Board 147: the uploaded file is checked, recorded and captured (the same 142 view follows). */
export const confirmManualUploadAction = defineAction({
  name: 'quotes.manual_confirm',
  schema: z.object({
    recipientId: z.uuid(),
    key: z.string().min(10).max(300),
    filename: z.string().min(1).max(200),
    ...ids,
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const r = await confirmManualUpload({
      recipientId: i.recipientId,
      key: i.key,
      filename: i.filename,
      userId: ctx.user.id,
    })
    revalidatePath(`/enquiries/${i.enquiryRef}/compare`)
    return r
  },
})

/** Board 147: pasted prices, stored as a text source and captured. */
export const pasteManualPricesAction = defineAction({
  name: 'quotes.manual_paste',
  schema: z.object({ recipientId: z.uuid(), text: z.string().min(1).max(50_000), ...ids }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const r = await pasteManualPrices({
      recipientId: i.recipientId,
      text: i.text,
      userId: ctx.user.id,
    })
    revalidatePath(`/enquiries/${i.enquiryRef}/compare`)
    return r
  },
})
