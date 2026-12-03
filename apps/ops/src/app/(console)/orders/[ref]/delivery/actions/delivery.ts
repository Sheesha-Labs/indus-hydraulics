'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  confirmPod,
  generateDeliveryNote,
  recordDeliveryCondition,
  recordTrackingEvent,
  startPodUpload,
  TRACKING_KINDS,
} from '../../../../../../server/orders/delivery'

/** Board 45 (S26-T02): tracking, the delivery note, the signed copy and the condition. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const done = (orderRef: string) => revalidatePath(`/orders/${orderRef}/delivery`)

export const trackingAction = defineAction({
  name: 'delivery.tracking',
  schema: z.object({
    orderRef: ref,
    shipmentId: z.uuid(),
    at: z.iso.datetime({ local: true }),
    kind: z.enum(TRACKING_KINDS),
    location: z.string().trim().max(120).nullable(),
    text: z.string().trim().max(500).nullable(),
    clientVisible: z.boolean(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await recordTrackingEvent(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const generateDnAction = defineAction({
  name: 'delivery.generate_dn',
  schema: z.object({ orderRef: ref, shipmentId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const id = await generateDeliveryNote(ctx.user, i.orderRef, i.shipmentId)
    done(i.orderRef)
    return { id }
  },
})

export const startPodAction = defineAction({
  name: 'delivery.pod_upload',
  schema: z.object({
    orderRef: ref,
    shipmentId: z.uuid(),
    filename: z.string().min(1).max(200),
    size: z.number().int().positive(),
    mime: z.string().max(60),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef: _r, ...i }) => startPodUpload(i),
})

export const confirmPodAction = defineAction({
  name: 'delivery.pod_confirm',
  schema: z.object({
    orderRef: ref,
    shipmentId: z.uuid(),
    key: z.string().min(5).max(400),
    filename: z.string().min(1).max(200),
    receivedBy: z.string().trim().min(2).max(120),
    signedAt: z.iso.datetime({ local: true }),
    stampPresent: z.boolean(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    const id = await confirmPod(ctx.user, i)
    done(orderRef)
    return { id }
  },
})

export const conditionAction = defineAction({
  name: 'delivery.condition',
  schema: z.object({
    orderRef: ref,
    shipmentId: z.uuid(),
    condition: z.enum(['accepted_in_full', 'accepted_with_remarks', 'partial']),
    remarks: z
      .array(
        z.object({
          orderLineId: z.uuid(),
          kind: z.enum(['damage', 'shortage', 'other']),
          qty: z.number().positive().nullable(),
          note: z.string().trim().min(2).max(300),
        })
      )
      .max(50),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    const out = await recordDeliveryCondition(ctx.user, i)
    done(orderRef)
    return out
  },
})
