'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  askSupplier,
  chooseClientCharge,
  draftClientChangeReply,
  draftPoAmendments,
  openClientChange,
  recordSupplierAnswer,
  resolveClientChange,
} from '../../../../../../server/orders/exceptions/client-change'

/** Board 198 (S28-T04): open, supplier answers and questions, the charge, the drafts, resolve. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const done = (orderRef: string) => revalidatePath(`/orders/${orderRef}/exceptions/client-change`)

export const openClientChangeAction = defineAction({
  name: 'exceptions.client_change.open',
  schema: z.object({
    orderRef: ref,
    kind: z.enum(['date_change', 'quantity_change', 'cancellation']),
    orderLineIds: z.array(z.uuid()).min(1).max(100),
    quote: z.string().trim().max(1000).nullable(),
    newDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    newQty: z.record(z.uuid(), z.number().min(0).max(1_000_000)),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const id = await openClientChange(ctx.user, i)
    done(i.orderRef)
    return { id }
  },
})

export const supplierAnswerAction = defineAction({
  name: 'exceptions.client_change.answer',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    supplierPoLineId: z.uuid(),
    canCancel: z.boolean(),
    feePct: z.number().min(0).max(100).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await recordSupplierAnswer(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const askSupplierAction = defineAction({
  name: 'exceptions.client_change.ask',
  schema: z.object({ orderRef: ref, exceptionId: z.uuid(), supplierPoId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await askSupplier(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const chooseChargeAction = defineAction({
  name: 'exceptions.client_change.charge',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    policy: z.enum(['per_terms', 'cost_only', 'waive']),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await chooseClientCharge(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const draftClientChangeAction = defineAction({
  name: 'exceptions.client_change.draft',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    what: z.enum(['client_reply', 'po_amendments']),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const n =
      i.what === 'client_reply'
        ? (await draftClientChangeReply(ctx.user, i.exceptionId), 1)
        : await draftPoAmendments(ctx.user, i.exceptionId)
    done(i.orderRef)
    return { drafted: n }
  },
})

export const resolveClientChangeAction = defineAction({
  name: 'exceptions.client_change.resolve',
  schema: z.object({ orderRef: ref, exceptionId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await resolveClientChange(ctx.user, i.exceptionId)
    done(i.orderRef)
    return null
  },
})
