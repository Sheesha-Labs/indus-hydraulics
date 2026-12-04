'use client'

import { useRouter } from 'next/navigation'
import { dismissNotificationAction, markNotificationsRead } from '../../actions/notifications'
import type { FeedRow } from '../../server/notify/feed'
import NotificationList from './NotificationList'

/** The /notifications page's list: following a row marks it read; "Dismiss" closes one only a person can. */
export default function NotificationsHistory({
  rows,
  emptyText,
  empty,
}: {
  rows: FeedRow[]
  emptyText: string
  /** S35-T02: nothing at all (board 225 house style); `emptyText` stays for an empty page or tab. */
  empty?: React.ReactNode
}) {
  const router = useRouter()
  if (!rows.length && empty) return empty
  return (
    <NotificationList
      rows={rows}
      emptyText={emptyText}
      onFollow={(r) => {
        if (r.unread) void markNotificationsRead({ ids: [r.id] })
      }}
      onDismiss={async (r) => {
        const res = await dismissNotificationAction({ id: r.id })
        if (res.success) router.refresh()
      }}
    />
  )
}
