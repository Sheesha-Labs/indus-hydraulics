'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  createOrderFromPo,
  decidePoDifference,
} from '../../../../../../server/orders/po-check/decide'

/**
 * Board 69 (S22-T04): decide a PO difference, and create the order. The Owner or a Helper (an owner decision is the
 * Owner's, and orders above the value guardrail are the Owner's, both checked in the server module).
 */
const ref = z.string().regex(/^ENQ-\d{4}-\d{4,}$/)

export const decidePoDifferenceAction = defineAction({
  name: 'po_check.decide',
  schema: z.object({
    enquiryRef: ref,
    poCheckId: z.uuid(),
    key: z.string().regex(/^(line|added|term):[a-z0-9_]+$/),
    decision: z.enum(['accept', 'ask_client', 'owner_decision', 'ours_applies', 'reject']),
    note: z.string().trim().max(400).nullable().optional(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await decidePoDifference(ctx.user, {
      poCheckId: i.poCheckId,
      key: i.key,
      decision: i.decision,
      note: i.note ?? null,
    })
    revalidatePath(`/enquiries/${i.enquiryRef}/quotation`)
    return out
  },
})

export const createOrderFromPoAction = defineAction({
  name: 'po_check.create_order',
  schema: z.object({ enquiryRef: ref, poCheckId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await createOrderFromPo(ctx.user, i.poCheckId)
    revalidatePath(`/enquiries/${i.enquiryRef}`)
    redirect(`/orders/${out.orderRef}/confirmation`)
  },
})
