'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../lib/define-action'
import {
  archiveWalkthrough,
  dismissFirstHour,
  startWalkthrough,
} from '../../../../server/onboarding/first-hour'

/** Board 224 actions (S35-T01), the Owner's: start the walk-through on one email, close it, close the checklist. */
export const startWalkthroughAction = defineAction({
  name: 'onboarding.walkthrough.start',
  schema: z.object({ messageId: z.uuid() }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const out = await startWalkthrough(i.messageId, ctx.user.id)
    revalidatePath('/today')
    return out
  },
})

export const archiveWalkthroughAction = defineAction({
  name: 'onboarding.walkthrough.archive',
  schema: z.object({}),
  roles: ['owner'],
  handler: async () => {
    await archiveWalkthrough()
    revalidatePath('/today')
    return { archived: true }
  },
})

export const dismissFirstHourAction = defineAction({
  name: 'onboarding.first_hour.dismiss',
  schema: z.object({}),
  roles: ['owner'],
  handler: async () => {
    await dismissFirstHour()
    revalidatePath('/today')
    return { dismissed: true }
  },
})
