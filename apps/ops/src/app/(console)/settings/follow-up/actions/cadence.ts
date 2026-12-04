'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../lib/define-action'
import { saveCadence } from '../../../../../server/followup/cadences'

/** Settings › Follow-up cadence: save one cadence's steps (Owner). The schema is checked again in ops-core. */
export const saveCadenceAction = defineAction({
  name: 'settings.follow_up_cadence.save',
  schema: z.object({
    id: z.uuid(),
    makeDefault: z.boolean(),
    steps: z.object({
      anchor: z.enum(['sent', 'award']),
      touches: z
        .array(
          z.object({
            afterWorkingDays: z.number().int().min(0).max(260),
            kind: z.enum(['reminder_to_user', 'email_to_client']),
          })
        )
        .max(12),
      after: z
        .object({
          everyWorkingDays: z.number().int().min(1).max(260),
          maxMore: z.number().int().min(0).max(52).nullable(),
          thenTask: z.boolean(),
        })
        .nullable(),
    }),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await saveCadence(ctx.user, i)
    revalidatePath('/settings/follow-up')
    return { saved: true }
  },
})
