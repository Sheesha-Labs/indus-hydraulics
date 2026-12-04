'use server'

import { TIP_KEYS } from '@indus/ops-core'
import { z } from 'zod'
import { defineAction } from '../lib/define-action'
import { dismissTip } from '../server/help/tips'

/**
 * Guided tips (S35-T03): "Got it" on a tip, for the signed-in person only. Idempotent (an upsert on
 * userId + tipKey); an unknown key is refused by the schema. "Show tips again" is settings.reset_tips.
 */
export const dismissTipAction = defineAction({
  name: 'tips.dismiss',
  schema: z.object({ tipKey: z.enum(TIP_KEYS) }),
  roles: ['owner', 'helper'],
  handler: async ({ tipKey }, ctx) => ({ dismissed: await dismissTip(ctx.user.id, tipKey) }),
})
