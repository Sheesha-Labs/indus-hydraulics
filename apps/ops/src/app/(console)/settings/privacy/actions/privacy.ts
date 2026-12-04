'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction, SafeError } from '../../../../../lib/define-action'
import { startExport } from '../../../../../server/export/run'
import { SettingInvalidError, updateSetting } from '../../../../../server/settings/update'

/**
 * Board 217 actions (S34-T04), all the Owner's. Settings saves go through the settings service (version check,
 * activity row, sign-off on an Owner save). The AI statement is confirmed only with the date it was checked and the
 * pages it was checked against.
 */
const PATH = '/settings/privacy'
const done = () => {
  revalidatePath(PATH)
  revalidatePath('/settings')
}
async function save(
  key: Parameters<typeof updateSetting>[0],
  value: unknown,
  version: number,
  user: Parameters<typeof updateSetting>[3]
) {
  try {
    const out = await updateSetting(key, value, version, user)
    done()
    return { version: out.version }
  } catch (e) {
    if (e instanceof SettingInvalidError)
      throw new SafeError(Object.values(e.fieldErrors)[0] ?? 'That value is not valid.')
    throw e
  }
}

export const startExportAction = defineAction({
  name: 'settings.privacy.export',
  schema: z.object({}),
  roles: ['owner'],
  handler: async (_i, ctx) => {
    const out = await startExport(ctx.user.id)
    done()
    return out
  },
})

export const updateRetentionAction = defineAction({
  name: 'settings.privacy.retention',
  schema: z.object({
    years: z.number().int().min(5, 'Keep records for at least 5 years.').max(20),
    version: z.number().int().min(0),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => save('retention', { years: i.years }, i.version, ctx.user),
})

export const setPurgeModeAction = defineAction({
  name: 'settings.privacy.purge_mode',
  schema: z.object({ mode: z.enum(['dry_run', 'live']), version: z.number().int().min(0) }),
  roles: ['owner'],
  handler: async (i, ctx) => save('retention.purge_mode', { mode: i.mode }, i.version, ctx.user),
})

export const saveAiStatementAction = defineAction({
  name: 'settings.privacy.ai_statement',
  schema: z.object({
    text: z.string().trim().min(20).max(2000),
    checkedAt: z.iso.date({ error: 'Give the date you checked the provider’s terms.' }),
    sourceUrls: z.array(z.url()).min(1, 'Add the page you checked it against.').max(10),
    version: z.number().int().min(0),
  }),
  roles: ['owner'],
  handler: async (i, ctx) =>
    save(
      'privacy.ai_statement',
      { text: i.text, checkedAt: i.checkedAt, sourceUrls: i.sourceUrls },
      i.version,
      ctx.user
    ),
})

export const confirmDataRegionAction = defineAction({
  name: 'settings.privacy.data_region',
  schema: z.object({
    database: z.string().trim().min(3).max(120),
    functions: z.string().trim().min(3).max(120),
    version: z.number().int().min(0),
  }),
  roles: ['owner'],
  handler: async (i, ctx) =>
    save(
      'privacy.data_region',
      {
        database: i.database,
        functions: i.functions,
        confirmedAt: new Date().toISOString().slice(0, 10),
      },
      i.version,
      ctx.user
    ),
})
