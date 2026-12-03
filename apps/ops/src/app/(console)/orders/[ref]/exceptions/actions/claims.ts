'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  closeClaim,
  draftClaimClientLetter,
  draftClaimEmail,
  openBackToBack,
  openClaim,
  recordPartyOutcome,
  setClaimPosition,
} from '../../../../../../server/orders/exceptions/claims'

/** Board 199 (S28-T05): open, position, back-to-back claims and their emails, outcomes, close. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const amount = z.string().regex(/^\d+(?:\.\d{1,4})?$/)
const ccy = z.string().regex(/^[A-Za-z]{3}$/)
const party = z.enum(['forwarder', 'insurer', 'supplier'])
const done = (orderRef: string) => revalidatePath(`/orders/${orderRef}/exceptions/claim`)

export const openClaimAction = defineAction({
  name: 'exceptions.claim.open',
  schema: z.object({
    orderRef: ref,
    shipmentId: z.uuid().nullable(),
    orderLineId: z.uuid(),
    qty: z.number().positive().nullable(),
    description: z.string().trim().min(3).max(1000),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const id = await openClaim(ctx.user, i)
    done(i.orderRef)
    return { id }
  },
})

export const claimPositionAction = defineAction({
  name: 'exceptions.claim.position',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    position: z.enum(['accept_replace', 'repair', 'credit_note', 'reject']),
    replacementCost: amount.nullable(),
    currency: ccy.nullable(),
    reason: z.string().trim().max(300).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await setClaimPosition(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const backToBackAction = defineAction({
  name: 'exceptions.claim.back_to_back',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    kind: party,
    companyId: z.uuid().nullable(),
    amount,
    currency: ccy,
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    const id = await openBackToBack(ctx.user, i)
    done(orderRef)
    return { id }
  },
})

export const draftClaimAction = defineAction({
  name: 'exceptions.claim.draft',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    to: z.enum(['forwarder', 'insurer', 'supplier', 'client']),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    if (i.to === 'client') await draftClaimClientLetter(ctx.user, i.exceptionId)
    else await draftClaimEmail(ctx.user, { exceptionId: i.exceptionId, kind: i.to })
    done(i.orderRef)
    return null
  },
})

export const partyOutcomeAction = defineAction({
  name: 'exceptions.claim.outcome',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    partyId: z.uuid(),
    outcome: z.enum(['resolved', 'rejected']),
    amountAgreed: amount.nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await recordPartyOutcome(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const closeClaimAction = defineAction({
  name: 'exceptions.claim.close',
  schema: z.object({ orderRef: ref, exceptionId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const net = await closeClaim(ctx.user, i.exceptionId)
    done(i.orderRef)
    revalidatePath(`/orders/${i.orderRef}/profit`)
    return { netAed: net }
  },
})
