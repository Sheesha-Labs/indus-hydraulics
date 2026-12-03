'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { draftFollowUpOn, extendLineOn } from '../../../../../../server/quotation/partial'
import { setPartialPreference } from '../../../../../../server/quotation/partial-preference'

/**
 * Boards 158 and 170 (S23-T03): the client's preference for lines to follow, "5 more working days" on a line, and
 * sending the priced lines as a supplementary or a revision (a draft; sending is #20, the Owner's).
 */
const ref = z.string().regex(/^ENQ-\d{4}-\d{4,}$/)

export const setPartialPreferenceAction = defineAction({
  name: 'partial.preference',
  schema: z.object({
    enquiryRef: ref,
    clientId: z.uuid(),
    preference: z.enum(['supplementary', 'revision', 'ask_each_time']),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await setPartialPreference(ctx.user, i.clientId, i.preference)
    revalidatePath(`/enquiries/${i.enquiryRef}`, 'layout')
    return { preference: i.preference }
  },
})

export const extendLineAction = defineAction({
  name: 'partial.extend',
  schema: z.object({ enquiryRef: ref, lineId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await extendLineOn(ctx.user, i.enquiryRef, i.lineId)
    revalidatePath(`/enquiries/${i.enquiryRef}`)
    return out
  },
})

export const draftFollowUpAction = defineAction({
  name: 'partial.draft',
  schema: z.object({ enquiryRef: ref, as: z.enum(['supplementary', 'revision']) }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await draftFollowUpOn(ctx.user, i.enquiryRef, i.as)
    revalidatePath(`/enquiries/${i.enquiryRef}`, 'layout')
    return out
  },
})
