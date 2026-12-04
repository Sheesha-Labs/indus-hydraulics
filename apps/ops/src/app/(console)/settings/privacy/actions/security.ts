'use server'

import { z } from 'zod'
import { emitEvent } from '../../../../../inngest/emit'
import { keyRingFromEnv } from '../../../../../lib/crypto'
import { defineAction, SafeError } from '../../../../../lib/define-action'
import { REKEY_REQUESTED, rekeyAllowed } from '../../../../../server/privacy/rekey'
import { RETENTION_PURGE_REQUESTED } from '../../../../../server/privacy/retention'

/**
 * Board 217 Owner actions (S34-T06): run the retention purge now (it follows the purge mode: a dry run reports
 * only) and re-encrypt every sealed value with the active key once a new key is in place.
 */
export const runPurgeNowAction = defineAction({
  name: 'settings.privacy.purge_now',
  schema: z.object({}),
  roles: ['owner'],
  handler: async () => {
    const day = new Date().toISOString().slice(0, 13)
    if (!(await emitEvent({ name: RETENTION_PURGE_REQUESTED, id: `retention:${day}`, data: {} })))
      throw new SafeError('The purge could not be started; try again.')
    return { queued: true }
  },
})

export const requestRekeyAction = defineAction({
  name: 'settings.privacy.rekey',
  schema: z.object({}),
  roles: ['owner'],
  handler: async (_i, ctx) => {
    const allowed = rekeyAllowed(keyRingFromEnv())
    if (!allowed.ok) throw new SafeError(allowed.reason)
    if (
      !(await emitEvent({
        name: REKEY_REQUESTED,
        id: `rekey:${Date.now()}`,
        data: { requestedById: ctx.user.id },
      }))
    )
      throw new SafeError('The re-key could not be started; try again.')
    return { queued: true }
  },
})
