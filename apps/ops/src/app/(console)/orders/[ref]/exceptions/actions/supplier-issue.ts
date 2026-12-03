'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  chooseSupplierIssueOption,
  draftSupplierIssueEmail,
  openSupplierIssue,
  recordSupplierOffer,
  resolveSupplierIssue,
} from '../../../../../../server/orders/exceptions/supplier-issue'

/** Board 197 (S28-T03): open, the supplier's offer, the decision and its drafts. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const done = (orderRef: string) => revalidatePath(`/orders/${orderRef}/exceptions/cannot-deliver`)

export const openSupplierIssueAction = defineAction({
  name: 'exceptions.supplier_issue.open',
  schema: z.object({
    orderRef: ref,
    supplierPoId: z.uuid(),
    orderLineIds: z.array(z.uuid()).min(1).max(50),
    trigger: z.enum(['cancelled', 'silent', 'price_change']),
    quote: z.string().trim().max(1000).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    const id = await openSupplierIssue({ kind: 'user', id: ctx.user.id }, i)
    done(orderRef)
    return { id }
  },
})

export const supplierOfferAction = defineAction({
  name: 'exceptions.supplier_issue.offer',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    replacementLeadWeeks: z.number().int().min(0).max(104).nullable(),
    newUnitPrice: z
      .string()
      .regex(/^\d+(?:\.\d{1,4})?$/)
      .nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await recordSupplierOffer(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const chooseSupplierIssueAction = defineAction({
  name: 'exceptions.supplier_issue.choose',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    optionKey: z.enum(['wait', 'resource', 'partial', 'accept_new_price']),
    reason: z.string().trim().max(300).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await chooseSupplierIssueOption(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const draftSupplierIssueAction = defineAction({
  name: 'exceptions.supplier_issue.draft',
  schema: z.object({
    orderRef: ref,
    exceptionId: z.uuid(),
    purpose: z.enum(['client_notice', 'supplier_cancellation', 'refund_request']),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await draftSupplierIssueEmail(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const resolveSupplierIssueAction = defineAction({
  name: 'exceptions.supplier_issue.resolve',
  schema: z.object({ orderRef: ref, exceptionId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await resolveSupplierIssue(ctx.user, i.exceptionId)
    done(i.orderRef)
    return null
  },
})
