'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { SafeError } from '../../../../../../lib/safe-message'
import { actionDefinition } from '../../../../../../server/assistant/registry'
import { requestAction } from '../../../../../../server/assistant/request'
import { draftableRfqs } from '../../../../../../server/sourcing/draft-rfq'
import '../../../../../../server/assistant/actions'

/**
 * "Draft N RFQs" (board 134, S12-T04): one send_supplier_rfqs request per ref whose group has lines and a
 * shortlist and nothing sent. Each becomes one Review card (board 105) with a draft per supplier. Idempotent per
 * ref and RFQ version: a second click while the first drafts asks for nothing new.
 */
export const draftRfqsAction = defineAction({
  name: 'sourcing.rfqs.draft',
  schema: z.object({ enquiryId: z.uuid(), enquiryRef: z.string().min(1).max(40) }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    if (!actionDefinition('send_supplier_rfqs')) throw new SafeError('RFQ drafting is not available yet.')
    const rfqs = await draftableRfqs(input.enquiryId)
    if (!rfqs.length) throw new SafeError('No group is ready: each needs lines, a ref and at least one supplier.')
    for (const r of rfqs)
      await requestAction({
        actionKey: 'send_supplier_rfqs',
        subjectType: 'supplier_rfq',
        subjectId: r.id,
        enquiryId: input.enquiryId,
        trigger: 'person',
        origin: 'live',
        sourceVersion: r.version,
        requestedById: ctx.user.id,
      })
    revalidatePath(`/enquiries/${input.enquiryRef}/suppliers`)
    revalidatePath(`/enquiries/${input.enquiryRef}/rfqs`)
    return { groups: rfqs.length }
  },
})
