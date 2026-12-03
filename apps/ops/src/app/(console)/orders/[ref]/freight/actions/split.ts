'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  assignLineToShipment,
  mergeShipments,
  proposeSplit,
  recordClientConsent,
  sendSplitConsent,
  setExtraFreightPolicy,
} from '../../../../../../server/orders/shipments'

/** Board 72 (S25-T05): propose a split, move lines, who pays, the client's consent, keep together. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const done = (orderRef: string) => revalidatePath(`/orders/${orderRef}/freight`)

export const proposeSplitAction = defineAction({
  name: 'split.propose',
  schema: z.object({ orderRef: ref }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const n = await proposeSplit(ctx.user, i.orderRef)
    done(i.orderRef)
    return { shipments: n }
  },
})

export const assignLineAction = defineAction({
  name: 'split.assign',
  schema: z.object({ orderRef: ref, orderLineId: z.uuid(), label: z.string().regex(/^[A-J]$/) }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await assignLineToShipment(ctx.user, i)
    done(i.orderRef)
    return null
  },
})

/** charge_client changes the client's price: refused for a Helper on the server. */
export const extraFreightPolicyAction = defineAction({
  name: 'split.policy',
  schema: z.object({
    orderRef: ref,
    shipmentId: z.uuid(),
    policy: z.enum(['absorb', 'charge_client']),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await setExtraFreightPolicy(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const sendConsentAction = defineAction({
  name: 'split.send_consent',
  schema: z.object({ orderRef: ref }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await sendSplitConsent(ctx.user, i.orderRef)
    done(i.orderRef)
    return null
  },
})

export const recordConsentAction = defineAction({
  name: 'split.consent',
  schema: z.object({
    orderRef: ref,
    consent: z.enum(['given', 'refused']),
    sourceMessageId: z.uuid().nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await recordClientConsent(ctx.user, i)
    done(i.orderRef)
    return null
  },
})

export const keepTogetherAction = defineAction({
  name: 'split.merge',
  schema: z.object({ orderRef: ref }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await mergeShipments(ctx.user, i.orderRef)
    done(i.orderRef)
    return null
  },
})
