import 'server-only'
import { z } from 'zod'
import { notificationFeed, type Feed } from '../server/notify/feed'

/** /notifications (S30-T01): the tab and cursor from the URL, validated, and the person's page of history. */
export const notificationsParams = z.object({
  tab: z
    .enum(['all', 'needs_you', 'done_for_you'])
    .optional()
    .catch(undefined)
    .transform((t) => t ?? 'all'),
  cursor: z
    .string()
    .regex(/^[0-9TZ:.-]+_[0-9a-f-]{36}$/)
    .optional()
    .catch(undefined),
})
export type NotificationsParams = z.output<typeof notificationsParams>

export function notificationsPage(userId: string, p: NotificationsParams): Promise<Feed> {
  return notificationFeed(userId, { tab: p.tab, cursor: p.cursor ?? null })
}
