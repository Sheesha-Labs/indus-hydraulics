'use client'

import type { NotificationTabKey } from '@indus/ops-core'
import { Button } from '@indus/ops-ui/controls'
import { Drawer } from '@indus/ops-ui/overlay'
import { InlineState } from '@indus/ops-ui/states'
import type { Route } from 'next'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationsRead,
} from '../../actions/notifications'
import type { Feed, FeedRow } from '../../server/notify/feed'
import NotificationList from '../notifications/NotificationList'
import { useShell } from './Providers'
import { useReturnFocus } from './use-return-focus'

/** Board 181: per-event settings; the safety events cannot be turned off there. */
export const NOTIFICATION_SETTINGS_HREF = '/settings/notifications'

const TABS: ReadonlyArray<{ key: NotificationTabKey; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'needs_you', label: 'Needs you' },
  { key: 'done_for_you', label: 'Done for you' },
]

const EMPTY: Record<NotificationTabKey, string> = {
  all: 'Nothing new. Notifications resolve themselves when the thing is done.',
  needs_you: 'Nothing new. A bank-detail change or a disconnected mailbox always shows here.',
  done_for_you: 'Nothing new.',
}

/**
 * S02 · Notifications (board 180 / S02a): the bell's modal Drawer (scrim, focus trapped, Escape closes, focus
 * back to the bell). Tabs All · Needs you · Done for you with counts, rows grouped Now · Today · Earlier with
 * one action each, "Mark all read", and "Notification settings →". Reads `listNotifications` on open and on
 * every tab change; following a row marks it read.
 */
export default function NotificationsPanel() {
  const shell = useShell()
  const open = shell.panels.notifications
  const opener = useReturnFocus(open)
  const [tab, setTab] = useState<NotificationTabKey>('all')
  const [feed, setFeed] = useState<Feed | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  const apply = useCallback((r: Awaited<ReturnType<typeof listNotifications>>) => {
    if (r.success) {
      setFeed(r.data)
      setFailed(null)
    } else setFailed(r.error)
  }, [])

  useEffect(() => {
    if (!open) return
    let live = true
    void listNotifications({ tab }).then((r) => {
      if (live) apply(r)
    })
    return () => {
      live = false
    }
  }, [open, tab, apply])

  const follow = (row: FeedRow) => {
    if (row.unread) void markNotificationsRead({ ids: [row.id] })
    shell.close('notifications')
  }

  const markAll = async () => {
    const r = await markAllNotificationsRead({})
    if (r.success) apply(await listNotifications({ tab }))
  }

  const counts = feed?.counts

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => (next ? shell.open('notifications') : shell.close('notifications'))}
      variant="shell"
      title="Notifications"
      width={420}
      returnFocusRef={opener}
      actions={
        <Button variant="ghost" size="sm" disabled={!feed || feed.unread === 0} onClick={markAll}>
          Mark all read
        </Button>
      }
      tabs={{
        items: TABS.map((t) => {
          const n = counts?.[t.key] ?? 0
          if (t.key === 'done_for_you' || n === 0) return { ...t }
          return t.key === 'needs_you'
            ? { ...t, count: n, countTone: 'bad' as const }
            : { ...t, count: n }
        }),
        value: tab,
        onValueChange: (k) => setTab(k as NotificationTabKey),
      }}
      footer={
        <Link
          href={NOTIFICATION_SETTINGS_HREF as Route}
          onClick={() => shell.close('notifications')}
          className="io-focus rounded-io-tag text-io-accent hover:text-io-accent-hover text-[13px] font-medium"
        >
          Notification settings →
        </Link>
      }
    >
      {failed ? (
        <InlineState kind="error" text={failed} />
      ) : !feed ? (
        <InlineState kind="loading" />
      ) : (
        <NotificationList rows={feed.rows} onFollow={follow} emptyText={EMPTY[tab]} />
      )}
    </Drawer>
  )
}
