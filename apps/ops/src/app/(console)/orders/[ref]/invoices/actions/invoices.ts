'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  approveTaxInvoice,
  discardDraftInvoice,
  draftTaxInvoice,
} from '../../../../../../server/money/invoices'
import { draftCreditNote } from '../../../../../../server/money/invoice-send'

/** Board 46 (S26-T03): draft a tax invoice, discard a draft, send (the Owner's; gated on Zoho). */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const done = (orderRef: string) => revalidatePath(`/orders/${orderRef}/invoices`)

export const draftInvoiceAction = defineAction({
  name: 'invoices.draft',
  schema: z.object({ orderRef: ref, shipmentId: z.uuid().nullable() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const id = await draftTaxInvoice(ctx.user, i)
    done(i.orderRef)
    return { id }
  },
})

export const discardInvoiceAction = defineAction({
  name: 'invoices.discard',
  schema: z.object({ orderRef: ref, invoiceId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await discardDraftInvoice(ctx.user, i.invoiceId)
    done(i.orderRef)
    return null
  },
})

export const sendInvoiceAction = defineAction({
  name: 'invoices.send',
  schema: z.object({ orderRef: ref, invoiceId: z.uuid() }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const out = await approveTaxInvoice(ctx.user, i.invoiceId)
    done(i.orderRef)
    return out
  },
})

/** S27: a credit note against a sent tax invoice (the Owner's), drafted here and sent with sendInvoiceAction. */
export const draftCreditNoteAction = defineAction({
  name: 'invoices.credit_note',
  schema: z.object({
    orderRef: ref,
    invoiceId: z.uuid(),
    amount: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
    reason: z.string().trim().min(3).max(500),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const id = await draftCreditNote(ctx.user, i)
    done(i.orderRef)
    return { id }
  },
})
