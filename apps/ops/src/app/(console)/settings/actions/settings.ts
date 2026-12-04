'use server'

import { TIP_KEYS } from '@indus/ops-core'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction, SafeError } from '../../../../lib/define-action'
import { writeAudit } from '../../../../lib/audit'
import {
  carrySignoffAny,
  confirmSignoffAny,
  SIGNOFF_TABLE_NAMES,
} from '../../../../server/settings/signoff-any'
import { pageFor } from '../../../../lib/settings-meta'
import { isSettingKey } from '../../../../server/settings/registry'
import { SettingInvalidError, updateSetting } from '../../../../server/settings/update'

/**
 * Settings home and Other rules actions (S34-T01). Confirming a default and saving a rule are the Owner's; the
 * settings service checks the version and writes the activity row. Showing tips again is anyone's, for themself.
 */
export const confirmSignoffAction = defineAction({
  name: 'settings.confirm_signoff',
  schema: z.object({
    sourceTable: z.enum(SIGNOFF_TABLE_NAMES as [string, ...string[]]),
    rowKey: z.string().min(1).max(200),
  }),
  roles: ['owner'],
  handler: async (input, ctx) => {
    const out = await confirmSignoffAny(input as Parameters<typeof confirmSignoffAny>[0], ctx.user)
    revalidatePath('/settings')
    return out
  },
})

/** S37-T06: carry an awaiting default past launch with a note and a review date (Owner). */
export const carrySignoffAction = defineAction({
  name: 'settings.signoff.carry',
  schema: z.object({
    sourceTable: z.enum(SIGNOFF_TABLE_NAMES as [string, ...string[]]),
    rowKey: z.string().min(1).max(200),
    note: z.string().trim().min(1).max(300),
    reviewOn: z.iso.date(),
  }),
  roles: ['owner'],
  handler: async (input, ctx) => {
    const out = await carrySignoffAny(input as Parameters<typeof carrySignoffAny>[0], ctx.user)
    revalidatePath('/settings')
    return out
  },
})

export const saveRuleSettingAction = defineAction({
  name: 'settings.save_rule',
  schema: z.object({
    key: z.string().min(1).max(80),
    value: z.unknown(),
    version: z.number().int().min(0),
  }),
  roles: ['owner'],
  handler: async (input, ctx) => {
    if (!isSettingKey(input.key)) throw new SafeError('That setting does not exist.')
    try {
      const out = await updateSetting(input.key, input.value, input.version, ctx.user)
      revalidatePath('/settings/rules')
      revalidatePath(pageFor(input.key))
      revalidatePath('/settings')
      return { version: out.version }
    } catch (e) {
      if (e instanceof SettingInvalidError)
        throw new SafeError(Object.values(e.fieldErrors)[0] ?? 'That value is not valid.')
      throw e
    }
  },
})

export const resetTipsAction = defineAction({
  name: 'settings.reset_tips',
  schema: z.object({}),
  roles: ['owner', 'helper'],
  handler: async (_input, ctx) =>
    ctx.withTx(async (tx) => {
      // Only the guided tips (S35-T03): `welcome.seen` lives in the same table and must stay, or the
      // Owner is sent back to the first-run welcome.
      const { count } = await tx.tipState.deleteMany({
        where: { userId: ctx.user.id, tipKey: { in: [...TIP_KEYS] } },
      })
      await writeAudit(tx, ctx.user.id, {
        subjectType: 'user',
        subjectId: ctx.user.id,
        kind: 'settings',
        field: 'tips',
        after: { reset: count },
        note: 'Tips will show again',
      })
      return { reset: count }
    }),
})
