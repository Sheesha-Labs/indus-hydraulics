'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { SafeError } from '../../../../../../lib/safe-message'
import { emitEvent } from '../../../../../../inngest/emit'
import { RFQ_DRAFT_REQUESTED } from '../../../../../../inngest/sourcing/rfq-draft'
import { draftableRfqs } from '../../../../../../server/sourcing/draft-rfq'
import '../../../../../../server/assistant/actions'

/**
 * "Draft N RFQs" (board 134, S12-T04): one ops.rfq.draft run per ref whose group has lines and a shortlist and
 * nothing sent. The run drafts an email per supplier, then asks for one Review card per ref (board 105).
 * Idempotent per ref and RFQ version: a second click while the first drafts asks for nothing new.
 */
export const draftRfqsAction = defineAction({
  name: 'sourcing.rfqs.draft',
  schema: z.object({ enquiryId: z.uuid(), enquiryRef: z.string().min(1).max(40) }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const rfqs = await draftableRfqs(input.enquiryId)
    if (!rfqs.length)
      throw new SafeError('No group is ready: each needs lines, a ref and at least one supplier.')
    for (const r of rfqs)
      await emitEvent({
        name: RFQ_DRAFT_REQUESTED,
        id: `rfq-draft:${r.id}:${r.version}`,
        data: { rfqId: r.id, enquiryId: input.enquiryId, userId: ctx.user.id, version: r.version },
      })
    revalidatePath(`/enquiries/${input.enquiryRef}/suppliers`)
    revalidatePath(`/enquiries/${input.enquiryRef}/rfqs`)
    return { groups: rfqs.length }
  },
})
