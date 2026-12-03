'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  bookFreight,
  captureFreightQuote,
  declineFreightRequest,
  QUOTE_MODES,
  requestFreightQuotes,
  selectFreightQuote,
} from '../../../../../../server/orders/freight'

/** Board 43 (S25-T03, T04): ask forwarders, record their quotes, choose one, book it. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const done = (orderRef: string) => revalidatePath(`/orders/${orderRef}/freight`)
const flag = z.boolean().nullable()

export const requestFreightAction = defineAction({
  name: 'freight.request',
  schema: z.object({ orderRef: ref, forwarderIds: z.array(z.uuid()).min(1).max(8) }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const n = await requestFreightQuotes(ctx.user, i)
    done(i.orderRef)
    return { drafted: n }
  },
})

export const captureFreightAction = defineAction({
  name: 'freight.capture',
  schema: z.object({
    orderRef: ref,
    forwarderId: z.uuid(),
    forwarderRef: z.string().trim().max(80).nullable(),
    mode: z.enum(QUOTE_MODES),
    route: z.string().trim().max(120).nullable(),
    transitDays: z.number().int().min(0).max(180).nullable(),
    etaDate: z.iso.date().nullable(),
    amount: z.string().regex(/^\d+(?:\.\d{1,4})?$/),
    currency: z.string().regex(/^[A-Za-z]{3}$/),
    includes: z.object({
      pickup: flag,
      exportClearance: flag,
      insurance: flag,
      uaeCustoms: flag,
      delivery: flag,
    }),
    validUntil: z.iso.date().nullable(),
    quoteDate: z.iso.date(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ includes, ...i }, ctx) => {
    const id = await captureFreightQuote(ctx.user, { ...i, includes })
    done(i.orderRef)
    return { id }
  },
})

export const declineFreightAction = defineAction({
  name: 'freight.decline',
  schema: z.object({ orderRef: ref, requestId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await declineFreightRequest(ctx.user, i.requestId)
    done(i.orderRef)
    return null
  },
})

export const selectFreightAction = defineAction({
  name: 'freight.select',
  schema: z.object({ orderRef: ref, quoteId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await selectFreightQuote(ctx.user, i.quoteId)
    done(i.orderRef)
    revalidatePath(`/orders/${i.orderRef}/suppliers`)
    return null
  },
})

/** Booking: refused while paused or expired; below the 12% floor only the Owner, with a reason (checked server-side). */
export const bookFreightAction = defineAction({
  name: 'freight.book',
  schema: z.object({
    orderRef: ref,
    quoteId: z.uuid(),
    reason: z.string().trim().max(500).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await bookFreight(ctx.user, i)
    done(i.orderRef)
    return null
  },
})
