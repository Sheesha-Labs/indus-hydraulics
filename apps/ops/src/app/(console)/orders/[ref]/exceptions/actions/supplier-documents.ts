'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  acceptInvoiceVariance,
  queryInvoiceMismatch,
  recordPackingList,
  recordSupplierInvoice,
} from '../../../../../../server/orders/exceptions/supplier-documents'

/** Board 200 (S28-T06): the invoice and packing list as received, the query, the Owner's acceptance. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const amount = z.string().regex(/^\d+(?:\.\d{1,4})?$/)
const done = (orderRef: string) => {
  revalidatePath(`/orders/${orderRef}/exceptions/supplier-documents`)
  revalidatePath(`/orders/${orderRef}/suppliers`)
}

export const recordInvoiceAction = defineAction({
  name: 'exceptions.supplier_documents.invoice',
  schema: z.object({
    orderRef: ref,
    supplierPoId: z.uuid(),
    number: z.string().trim().min(1).max(60),
    currency: z.string().regex(/^[A-Za-z]{3}$/),
    total: amount,
    charges: z.array(z.object({ label: z.string().trim().min(1).max(80), amount })).max(10),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    const id = await recordSupplierInvoice(ctx.user, i)
    done(orderRef)
    return { id }
  },
})

export const recordPackingListAction = defineAction({
  name: 'exceptions.supplier_documents.packing_list',
  schema: z.object({
    orderRef: ref,
    supplierPoId: z.uuid(),
    number: z.string().trim().max(60),
    cases: z.number().int().min(0).max(10_000).nullable(),
    grossKg: amount,
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    const r = await recordPackingList(ctx.user, i)
    done(orderRef)
    return r
  },
})

export const queryInvoiceAction = defineAction({
  name: 'exceptions.supplier_documents.query',
  schema: z.object({ orderRef: ref, exceptionId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await queryInvoiceMismatch(ctx.user, i.exceptionId)
    done(i.orderRef)
    return null
  },
})

export const acceptVarianceAction = defineAction({
  name: 'exceptions.supplier_documents.accept',
  schema: z.object({ orderRef: ref, exceptionId: z.uuid() }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await acceptInvoiceVariance(ctx.user, i.exceptionId)
    done(i.orderRef)
    return null
  },
})
