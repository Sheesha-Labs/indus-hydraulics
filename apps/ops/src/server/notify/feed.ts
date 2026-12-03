import 'server-only'
import {
  actionLabelOf,
  DONE_BY_ASSISTANT,
  notificationGroupOf,
  notificationToneOf,
  threadTime,
  type ActionLabel,
  type NotificationGroup,
  type NotificationTabKey,
  type NotificationTone,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'

/**
 * The notification centre's read (S30-T01, board 180 and the /notifications page): one user's rows for a tab,
 * newest first, keyset-paginated on (createdAt, id), with the three tab counts. Titles may name a client or a
 * supplier (console only); nothing here carries a bank detail (raise never writes one).
 */
export const FEED_PAGE = 50

export interface FeedRow {
  id: string
  tone: NotificationTone
  title: string
  sub: string
  /** "09:02", "Yesterday", "Mon", "15 Sep". */
  time: string
  group: NotificationGroup
  href: string
  action: ActionLabel
  unread: boolean
  resolved: boolean
  /** A row only a person can close shows "Dismiss" in its menu. */
  dismissible: boolean
}

export interface Feed {
  rows: FeedRow[]
  counts: Record<NotificationTabKey, number>
  /** Unread and open: the bell. */
  unread: number
  nextCursor: string | null
}

/** S30-T03: a row whose person chose Brief only (or Off) for its event stays out of the bell. */
const IN_APP = { channels: { has: 'in_app' as const } }

function whereFor(userId: string, tab: NotificationTabKey): Prisma.NotificationWhereInput {
  if (tab === 'needs_you') return { userId, resolvedAt: null, ...IN_APP }
  if (tab === 'done_for_you') return { userId, resolvedReason: DONE_BY_ASSISTANT }
  return { userId, ...IN_APP }
}

/** `<iso>_<id>`: the last row's sort key. */
function decodeCursor(cursor: string | null | undefined): { at: Date; id: string } | null {
  if (!cursor) return null
  const [iso, id] = cursor.split('_')
  const at = new Date(iso ?? '')
  return id && !Number.isNaN(at.getTime()) ? { at, id } : null
}

export async function notificationFeed(
  userId: string,
  input: { tab: NotificationTabKey; cursor?: string | null | undefined; limit?: number },
  now = new Date()
): Promise<Feed> {
  const limit = input.limit ?? FEED_PAGE
  const after = decodeCursor(input.cursor)
  const base = whereFor(userId, input.tab)
  const [rows, all, needs, done, unread] = await opsDb.$transaction([
    opsDb.notification.findMany({
      where: after
        ? {
            AND: [
              base,
              {
                OR: [
                  { createdAt: { lt: after.at } },
                  { createdAt: after.at, id: { lt: after.id } },
                ],
              },
            ],
          }
        : base,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: {
        id: true,
        event: true,
        severity: true,
        title: true,
        body: true,
        actionUrl: true,
        actionLabel: true,
        urgent: true,
        createdAt: true,
        readAt: true,
        resolvedAt: true,
        resolvedReason: true,
      },
    }),
    opsDb.notification.count({ where: whereFor(userId, 'all') }),
    opsDb.notification.count({ where: whereFor(userId, 'needs_you') }),
    opsDb.notification.count({ where: whereFor(userId, 'done_for_you') }),
    opsDb.notification.count({ where: { userId, resolvedAt: null, readAt: null, ...IN_APP } }),
  ])
  const page = rows.slice(0, limit)
  const last = rows.length > limit ? page.at(-1) : undefined
  return {
    rows: page.map((n) => {
      const resolved = n.resolvedAt !== null
      return {
        id: n.id,
        tone: notificationToneOf(n),
        title: n.title,
        sub:
          resolved && n.resolvedReason !== DONE_BY_ASSISTANT
            ? n.body
              ? `Resolved · ${n.body}`
              : 'Resolved'
            : (n.body ?? ''),
        time: threadTime(n.createdAt, now),
        group: notificationGroupOf(n.createdAt, now),
        href: n.actionUrl ?? '/notifications',
        action: actionLabelOf(n.event, n.actionLabel),
        unread: n.readAt === null && !resolved,
        resolved,
        dismissible: !resolved,
      }
    }),
    counts: { all, needs_you: needs, done_for_you: done },
    unread,
    nextCursor: last ? `${last.createdAt.toISOString()}_${last.id}` : null,
  }
}

/** The bell: unread and open, one indexed count (notification (userId, resolvedAt, createdAt)). */
export function unreadCount(userId: string): Promise<number> {
  return opsDb.notification.count({ where: { userId, resolvedAt: null, readAt: null, ...IN_APP } })
}

export async function markRead(userId: string, ids: readonly string[], now = new Date()) {
  const { count } = await opsDb.notification.updateMany({
    where: { userId, id: { in: [...ids] }, readAt: null },
    data: { readAt: now },
  })
  return count
}

export async function markAllRead(userId: string, now = new Date()) {
  const { count } = await opsDb.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: now },
  })
  return count
}
