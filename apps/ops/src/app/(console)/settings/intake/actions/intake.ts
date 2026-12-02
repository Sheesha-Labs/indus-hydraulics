'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../lib/define-action'
import { sendTestSubmission, testStatus } from '../../../../../server/intake/settings'
import { getSettings } from '../../../../../server/settings/get'
import { updateSetting } from '../../../../../server/settings/update'

/**
 * Board 235 (S19-T05): Settings › Intake. The values are settings rows saved through the settings service (version
 * check, audit, cache purge, awaiting sign-off); Owner only. The test submission goes through the website's own
 * outbox; anyone signed in may send one and watch it arrive.
 */
const PATH = '/settings/intake'
const version = z.number().int().min(0)

export const saveIntakeSettingsAction = defineAction({
  name: 'intake.save_settings',
  schema: z.object({
    spamFilter: z.enum(['off', 'standard', 'strict']),
    duplicateWindowDays: z.number().int().min(1).max(90),
    maxUploadMb: z.number().int().min(1).max(25),
    callbackAlertMinutes: z.number().int().min(1).max(1440),
    alertEmail: z.boolean(),
    promiseWording: z.string().trim().min(1, 'Write the promise.').max(200),
    versions: z.object({ intake: version, spam: version, alerts: version, callback: version }),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const [intake, alerts, callback] = await getSettings([
      'intake',
      'intake.alerts',
      'intake.callback',
    ] as const)
    const changed: string[] = []
    const save = async <K extends Parameters<typeof updateSetting>[0]>(
      key: K,
      before: unknown,
      after: unknown,
      v: number
    ) => {
      if (JSON.stringify(before) === JSON.stringify(after)) return
      await updateSetting(key, after, v, ctx.user)
      changed.push(key)
    }
    await save(
      'intake',
      intake,
      {
        ...intake,
        duplicateWindowDays: i.duplicateWindowDays,
        maxUploadMb: i.maxUploadMb,
        callbackAlertMinutes: i.callbackAlertMinutes,
      },
      i.versions.intake
    )
    await save('intake.spam', null, { filter: i.spamFilter }, i.versions.spam)
    await save('intake.alerts', alerts, { ...alerts, email: i.alertEmail }, i.versions.alerts)
    await save(
      'intake.callback',
      callback,
      { ...callback, promiseWording: i.promiseWording },
      i.versions.callback
    )
    revalidatePath(PATH)
    return { changed }
  },
})

export const sendTestSubmissionAction = defineAction({
  name: 'intake.send_test',
  schema: z.object({}),
  roles: ['owner', 'helper'],
  handler: async () => sendTestSubmission(),
})

export const testStatusAction = defineAction({
  name: 'intake.test_status',
  schema: z.object({ since: z.iso.datetime() }),
  roles: ['owner', 'helper'],
  handler: async (i) => testStatus(i.since),
})
