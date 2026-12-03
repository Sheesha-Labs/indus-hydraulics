'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../lib/define-action'
import { announce, fillBatch, requestFollowUps } from '../../../../../server/intake/follow-up'
import { restoreSpamSubmission } from '../../../../../server/intake/process'

/**
 * Board 238 "Obvious spam" (S19-T06): "Not spam" restores a submission the filter closed and processes it as if it
 * had just arrived (client, enquiry or call-back, the visitor's files and message for #5, the acknowledgement by
 * the usual rule). Owner or Helper.
 */
export const notSpamAction = defineAction({
  name: 'intake.not_spam',
  schema: z.object({ id: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const f = await restoreSpamSubmission(i.id, { id: ctx.user.id })
    await fillBatch(f)
    await announce(f)
    await requestFollowUps(f)
    revalidatePath('/mail/website')
    revalidatePath(`/mail/website/${i.id}`)
    return { enquiryRef: f.enquiryRef }
  },
})
