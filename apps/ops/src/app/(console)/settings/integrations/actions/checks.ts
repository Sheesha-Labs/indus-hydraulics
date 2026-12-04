'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction, SafeError } from '../../../../../lib/define-action'
import { checkAnthropic, requestFxFetch } from '../../../../../server/integrations/checks'

/** Board 218 checks (S34-T05): Owner or Helper; neither spends model tokens nor shows a key. */
export const fetchFxNowAction = defineAction({
  name: 'settings.integrations.fx_fetch',
  schema: z.object({}),
  roles: ['owner', 'helper'],
  handler: async () => {
    if (!(await requestFxFetch())) throw new SafeError('The fetch could not be queued; try again.')
    return { queued: true }
  },
})

export const checkAnthropicAction = defineAction({
  name: 'settings.integrations.anthropic_check',
  schema: z.object({}),
  roles: ['owner', 'helper'],
  handler: async () => {
    const r = await checkAnthropic()
    revalidatePath('/settings/integrations')
    return r
  },
})
