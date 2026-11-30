'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { requestAction } from '../../../../../../server/assistant/request'
import { addRecipient, removeRecipient } from '../../../../../../server/sourcing/shortlist'
import '../../../../../../server/assistant/actions'

/**
 * Board 134 / 105 · a supplier added to or taken off a group's RFQ by a person (S12-T03). Owner and Helper. Adding
 * refuses a blocked supplier and one without a verified contact; removing works until the RFQ is scheduled.
 */
const refresh = (ref: string) => {
  revalidatePath(`/enquiries/${ref}/suppliers`)
  revalidatePath(`/enquiries/${ref}/rfqs`)
  revalidatePath('/review')
}

export const addRecipientAction = defineAction({
  name: 'sourcing.recipient.add',
  schema: z.object({
    enquiryRef: z.string().min(1).max(40),
    rfqId: z.uuid(),
    supplierId: z.uuid(),
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const out = await addRecipient({ ...input, user: ctx.user })
    refresh(input.enquiryRef)
    return out
  },
})

export const removeRecipientAction = defineAction({
  name: 'sourcing.recipient.remove',
  schema: z.object({ enquiryRef: z.string().min(1).max(40), recipientId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    await removeRecipient({ ...input, user: ctx.user })
    refresh(input.enquiryRef)
    return { removed: input.recipientId }
  },
})

/** "Suggest suppliers": asks action #10 for the groups as they are now. */
export const suggestSuppliersAction = defineAction({
  name: 'sourcing.shortlist.request',
  schema: z.object({ enquiryId: z.uuid(), enquiryRef: z.string().min(1).max(40) }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const id = await requestAction({
      actionKey: 'pick_suppliers',
      subjectType: 'enquiry',
      subjectId: input.enquiryId,
      enquiryId: input.enquiryId,
      trigger: 'person',
      origin: 'live',
      sourceVersion: `person:${Date.now()}`,
      requestedById: ctx.user.id,
    })
    refresh(input.enquiryRef)
    return { requested: id }
  },
})
