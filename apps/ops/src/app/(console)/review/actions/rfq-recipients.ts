'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { emitEvent } from '../../../../inngest/emit'
import { RFQ_DRAFT_REQUESTED } from '../../../../inngest/sourcing/rfq-draft'
import { defineAction } from '../../../../lib/define-action'
import { addRecipient, removeRecipient } from '../../../../server/sourcing/shortlist'

/**
 * Board 105 · a supplier taken off or added to a Send supplier RFQs card (S12-T06). Owner, and the Helper with
 * canSendSupplierMail. Adding refuses a blocked supplier and one without a verified contact. Either way the RFQ is
 * redrafted (ops.rfq.draft): the new supplier gets its draft and check, and a fresh card replaces this one (the
 * old card is stale once its drafts change, so an approval of it is refused).
 */
const ids = { enquiryId: z.uuid(), enquiryRef: z.string().min(1).max(40), rfqId: z.uuid() }

async function redraft(i: { enquiryId: string; rfqId: string }, userId: string) {
  const version = `review:${Date.now()}`
  await emitEvent({
    name: RFQ_DRAFT_REQUESTED,
    id: `rfq-draft:${i.rfqId}:${version}`,
    data: { rfqId: i.rfqId, enquiryId: i.enquiryId, userId, version },
  })
}

export const removeRfqRecipientAction = defineAction({
  name: 'review.rfq.recipient.remove',
  schema: z.object({ ...ids, recipientId: z.uuid() }),
  roles: ['owner', 'helper'],
  flags: ['canSendSupplierMail'],
  handler: async (input, ctx) => {
    await removeRecipient({ recipientId: input.recipientId, user: ctx.user })
    await redraft(input, ctx.user.id)
    revalidatePath('/review')
    revalidatePath(`/enquiries/${input.enquiryRef}/rfqs`)
    return { removed: input.recipientId }
  },
})

export const addRfqRecipientAction = defineAction({
  name: 'review.rfq.recipient.add',
  schema: z.object({ ...ids, supplierId: z.uuid() }),
  roles: ['owner', 'helper'],
  flags: ['canSendSupplierMail'],
  handler: async (input, ctx) => {
    const out = await addRecipient({
      rfqId: input.rfqId,
      supplierId: input.supplierId,
      user: ctx.user,
    })
    await redraft(input, ctx.user.id)
    revalidatePath('/review')
    revalidatePath(`/enquiries/${input.enquiryRef}/rfqs`)
    return out
  },
})
