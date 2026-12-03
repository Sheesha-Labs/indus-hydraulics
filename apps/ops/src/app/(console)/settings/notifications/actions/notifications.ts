'use server'

import { DELIVERY_CHANNELS, err, ok, PREFERENCE_EVENTS, type Result } from '@indus/ops-core'
import * as Sentry from '@sentry/nextjs'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { z } from 'zod'
import { currentSessionId, requireOpsUser } from '../../../../../lib/access'
import { defineAction, SafeError } from '../../../../../lib/define-action'
import { env } from '../../../../../lib/env'
import { isExpectedRefusal, safeMessage } from '../../../../../lib/safe-message'
import { PreferenceError, savePreferences } from '../../../../../server/notify/preferences'
import {
  revokeSubscription,
  saveSubscription,
  sendPush,
  liveSubscriptions,
  vapidPublicKey,
} from '../../../../../server/notify/push'

/**
 * Board 181 actions (S30-T02). Everything is the person's own: their channels, hours, brief and phones. A locked
 * safety alert cannot be changed (refused here, and by the CHECK on notification_preference).
 */
const PATH = '/settings/notifications'
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use hh:mm')

export const saveNotificationPreferencesAction = defineAction({
  name: 'notifications.preferences.save',
  schema: z.object({
    events: z
      .array(
        z.object({
          event: z.enum(PREFERENCE_EVENTS),
          channels: z.array(z.enum(DELIVERY_CHANNELS)).max(5),
        })
      )
      .max(PREFERENCE_EVENTS.length),
    quietHoursStart: hhmm,
    quietHoursEnd: hhmm,
    weekendMode: z.enum(['same_as_weekdays', 'urgent_only', 'off']),
    travelModeUntil: z.iso.date().nullable(),
    briefEnabled: z.boolean(),
    briefTime: hhmm,
    eveningSummary: z.boolean(),
  }),
  roles: ['owner', 'helper'],
  readOnlySafe: true,
  handler: async (input, ctx) => {
    const out = await ctx
      .withTx((tx) => savePreferences(tx, ctx.user.id, input))
      .catch((e: unknown) => {
        if (e instanceof PreferenceError) throw new SafeError(e.message)
        throw e
      })
    revalidatePath(PATH)
    return out
  },
  audit: (input, out, { user }) => [
    ...out.changed.map((c) => ({
      subjectType: 'user' as const,
      subjectId: user.id,
      kind: 'settings' as const,
      field: `notification.${c.event}`,
      before: c.before,
      after: c.after,
    })),
    {
      subjectType: 'user' as const,
      subjectId: user.id,
      kind: 'settings' as const,
      field: 'notification.schedule',
      after: {
        quietHours: `${input.quietHoursStart}-${input.quietHoursEnd}`,
        weekendMode: input.weekendMode,
        travelModeUntil: input.travelModeUntil,
        brief: input.briefEnabled ? input.briefTime : 'off',
        eveningSummary: input.eveningSummary,
      },
    },
  ],
})

/** The browser's subscribe step needs the VAPID public key; null when push is not set up. */
export async function getPushConfig(): Promise<Result<{ publicKey: string | null }>> {
  try {
    await requireOpsUser()
    return ok({ publicKey: vapidPublicKey() })
  } catch (e) {
    if (!isExpectedRefusal(e)) Sentry.captureException(e)
    return err(safeMessage(e))
  }
}

export const savePushSubscriptionAction = defineAction({
  name: 'notifications.push.subscribe',
  schema: z.object({
    endpoint: z.url({ protocol: /^https$/ }).max(1000),
    keys: z.object({
      p256dh: z.string().min(40).max(200),
      auth: z.string().min(8).max(64),
    }),
    label: z.string().trim().min(1).max(60),
  }),
  roles: ['owner', 'helper'],
  readOnlySafe: true,
  handler: async (input, ctx) => {
    if (!vapidPublicKey()) throw new SafeError('Phone notifications are not set up yet.')
    const ua = (await headers()).get('user-agent')
    const out = await saveSubscription({
      userId: ctx.user.id,
      sessionId: await currentSessionId(),
      subscription: { endpoint: input.endpoint, keys: input.keys },
      label: input.label,
      userAgent: ua ? ua.slice(0, 300) : null,
    })
    revalidatePath(PATH)
    return out
  },
  audit: (input, out, { user }) => ({
    subjectType: 'user',
    subjectId: user.id,
    kind: 'settings',
    field: 'notification.push',
    after: { device: input.label, subscription: out.id },
  }),
})

export const revokePushSubscriptionAction = defineAction({
  name: 'notifications.push.revoke',
  schema: z.object({ id: z.uuid() }),
  roles: ['owner', 'helper'],
  readOnlySafe: true,
  handler: async (input, ctx) => {
    if (!(await revokeSubscription(ctx.user.id, input.id)))
      throw new SafeError('That device is already turned off.')
    revalidatePath(PATH)
    return { revoked: true }
  },
  audit: (input, _out, { user }) => ({
    subjectType: 'user',
    subjectId: user.id,
    kind: 'settings',
    field: 'notification.push',
    before: { subscription: input.id },
    after: 'off',
  }),
})

/** Dev only: a test push to the Owner's own phones. */
export const sendTestPushAction = defineAction({
  name: 'notifications.push.test',
  schema: z.object({}),
  roles: ['owner'],
  readOnlySafe: true,
  handler: async (_input, ctx) => {
    const e = env()
    if (e.APP_ENV === 'production' && e.OPS_KIT !== '1')
      throw new SafeError('Test notifications are for development only.')
    const subs = await liveSubscriptions([ctx.user.id])
    const outcomes = await Promise.all(
      subs.map((s) =>
        sendPush(s.id, {
          title: 'Test notification',
          body: 'Phone notifications are working.',
          url: '/settings/notifications',
          tag: 'test',
        })
      )
    )
    return { sent: outcomes.filter((o) => o === 'sent').length, devices: subs.length }
  },
})
