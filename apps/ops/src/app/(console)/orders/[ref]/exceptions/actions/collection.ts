'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  draftReadyForCollection,
  openCollection,
  recordCarrierBooking,
  recordCollection,
  recordReceivingCheck,
} from '../../../../../../server/orders/exceptions/collection'
import { cancelException } from '../../../../../../server/orders/exceptions/service'

/** Board 195 (S28-T01): open, receiving check, carrier booking, ready-for-collection email, collection recorded. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const done = (orderRef: string) => revalidatePath(`/orders/${orderRef}/exceptions/collection`)

export const openCollectionAction = defineAction({
  name: 'exceptions.collection.open',
  schema: z.object({ orderRef: ref }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const id = await openCollection(ctx.user, i.orderRef)
    done(i.orderRef)
    return { id }
  },
})

export const receivingCheckAction = defineAction({
  name: 'exceptions.collection.receiving',
  schema: z.object({
    orderRef: ref,
    shipmentId: z.uuid(),
    rows: z
      .array(z.object({ orderLineId: z.uuid(), countedQty: z.number().min(0) }))
      .min(1)
      .max(200),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    const r = await recordReceivingCheck(ctx.user, i)
    done(orderRef)
    return r
  },
})

export const carrierBookingAction = defineAction({
  name: 'exceptions.collection.carrier',
  schema: z.object({
    orderRef: ref,
    shipmentId: z.uuid(),
    carrierName: z.string().trim().min(2).max(120),
    driverName: z.string().trim().max(120).nullable(),
    driverPhone: z.string().trim().max(40).nullable(),
    vehicleNo: z.string().trim().max(40).nullable(),
    collectionWindow: z.string().trim().min(2).max(120),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await recordCarrierBooking(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const readyEmailAction = defineAction({
  name: 'exceptions.collection.ready_email',
  schema: z.object({ orderRef: ref, exceptionId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await draftReadyForCollection(ctx.user, i.exceptionId)
    done(i.orderRef)
    return null
  },
})

export const collectedAction = defineAction({
  name: 'exceptions.collection.collected',
  schema: z.object({
    orderRef: ref,
    shipmentId: z.uuid(),
    collectedAt: z.iso.datetime({ local: true }),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await recordCollection(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const cancelExceptionAction = defineAction({
  name: 'exceptions.cancel',
  schema: z.object({
    orderRef: ref,
    slug: z.string().max(40),
    exceptionId: z.uuid(),
    reason: z.string().trim().min(3).max(300),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await cancelException(ctx.user, i)
    revalidatePath(`/orders/${i.orderRef}/exceptions/${i.slug}`)
    return null
  },
})
