'use server'

import { err, ok, type Result } from '@indus/ops-core'
import * as Sentry from '@sentry/nextjs'
import { z } from 'zod'
import { requireOpsUser } from '../lib/access'
import { defineAction, SafeError } from '../lib/define-action'
import { isExpectedRefusal, SAFE_MESSAGES, safeMessage } from '../lib/safe-message'
import { markAllRead, markRead, notificationFeed, type Feed } from '../server/notify/feed'
import { dismissNotification } from '../server/notify/resolve'

/**
 * The notification centre (S30-T01, board 180): the bell's panel and the /notifications page read through
 * `listNotifications`; reading, "Mark all read" and "Dismiss" are actions on the person's own rows only.
 */
const listSchema = z.object({
  tab: z.enum(['all', 'needs_you', 'done_for_you']),
  cursor: z
    .string()
    .max(80)
    .regex(/^[0-9TZ:.-]+_[0-9a-f-]{36}$/)
    .nullish(),
})

export async function listNotifications(input: z.input<typeof listSchema>): Promise<Result<Feed>> {
  const parsed = listSchema.safeParse(input)
  if (!parsed.success) return err(SAFE_MESSAGES.invalid)
  try {
    const user = await requireOpsUser()
    return ok(await notificationFeed(user.id, parsed.data))
  } catch (e) {
    if (!isExpectedRefusal(e)) Sentry.captureException(e)
    return err(safeMessage(e))
  }
}

export const markNotificationsRead = defineAction({
  name: 'notifications.mark_read',
  schema: z.object({ ids: z.array(z.uuid()).min(1).max(200) }),
  roles: ['owner', 'helper'],
  readOnlySafe: true,
  handler: async (input, ctx) => ({ read: await markRead(ctx.user.id, input.ids) }),
})

export const markAllNotificationsRead = defineAction({
  name: 'notifications.mark_all_read',
  schema: z.object({}),
  roles: ['owner', 'helper'],
  readOnlySafe: true,
  handler: async (_input, ctx) => ({ read: await markAllRead(ctx.user.id) }),
})

export const dismissNotificationAction = defineAction({
  name: 'notifications.dismiss',
  schema: z.object({ id: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    if (!(await dismissNotification(ctx.user.id, input.id)))
      throw new SafeError('That notification is already resolved.')
    return { dismissed: true }
  },
})
