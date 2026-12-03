'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  buildClientPack,
  generatePackingList,
  requestMissingDocument,
  setRequirementNotApplicable,
} from '../../../../../../server/orders/shipping-docs'

/** Board 44 (S26-T01): request a missing document, generate the packing list, build the client pack. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const done = (orderRef: string) => revalidatePath(`/orders/${orderRef}/documents`)

export const requestDocumentAction = defineAction({
  name: 'documents.request',
  schema: z.object({ orderRef: ref, requirementId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await requestMissingDocument(ctx.user, i.requirementId)
    done(i.orderRef)
    return null
  },
})

export const notApplicableAction = defineAction({
  name: 'documents.not_applicable',
  schema: z.object({ orderRef: ref, requirementId: z.uuid(), on: z.boolean() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await setRequirementNotApplicable(ctx.user, i.requirementId, i.on)
    done(i.orderRef)
    return null
  },
})

export const generatePlAction = defineAction({
  name: 'documents.generate_pl',
  schema: z.object({ orderRef: ref, shipmentId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const id = await generatePackingList(ctx.user, i.orderRef, i.shipmentId)
    done(i.orderRef)
    return { id }
  },
})

/** The Owner alone may override a certificate finding, with a reason (checked on the server). */
export const buildPackAction = defineAction({
  name: 'documents.build_pack',
  schema: z.object({ orderRef: ref, overrideReason: z.string().trim().min(3).max(500).nullable() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const r = await buildClientPack(ctx.user, i)
    done(i.orderRef)
    return r
  },
})
