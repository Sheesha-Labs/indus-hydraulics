'use client'

import { GROUP_LABELS, type NotificationGroup } from '@indus/ops-core'
import { List, type ListItem } from '@indus/ops-ui/card'
import { Button } from '@indus/ops-ui/controls'
import type { Route } from 'next'
import Link from 'next/link'
import type { FeedRow } from '../../server/notify/feed'

export interface NotificationListProps {
  rows: FeedRow[]
  /** A row's link or action was followed: mark it read (and close the panel). */
  onFollow: (row: FeedRow) => void
  onDismiss?: (row: FeedRow) => void
  /** Rows already loaded before this page (the full page appends), so headings do not repeat. */
  emptyText: string
}

const ORDER: readonly NotificationGroup[] = ['now', 'today', 'earlier']

/**
 * Board 180's rows, grouped Now · Today · Earlier: tone dot, title (the record's link), sub, time and the one
 * action. Resolved rows are greyed with "Resolved". Every action is secondary; the view's primary is elsewhere.
 */
export default function NotificationList({
  rows,
  onFollow,
  onDismiss,
  emptyText,
}: NotificationListProps) {
  if (rows.length === 0) return <p className="text-io-ink-3 m-0 text-[12.5px]">{emptyText}</p>
  return (
    <div className="flex flex-col gap-3">
      {ORDER.map((group) => {
        const inGroup = rows.filter((r) => r.group === group)
        if (inGroup.length === 0) return null
        const items: ListItem[] = inGroup.map((r) => ({
          key: r.id,
          mark: r.tone,
          title: (
            <Link
              href={r.href as Route}
              onClick={() => onFollow(r)}
              data-unread={r.unread ? 'true' : undefined}
              className={
                r.resolved
                  ? 'io-focus rounded-io-tag text-io-ink-3 hover:underline'
                  : 'io-focus rounded-io-tag text-io-ink font-medium hover:underline'
              }
            >
              {r.title}
            </Link>
          ),
          sub: r.sub,
          right: (
            <span className="flex items-center gap-2">
              <span className="text-io-ink-3 text-[12px]">{r.time}</span>
              {r.resolved ? null : (
                <Button asChild variant="secondary" size="xs">
                  <Link href={r.href as Route} onClick={() => onFollow(r)}>
                    {r.action}
                  </Link>
                </Button>
              )}
              {r.dismissible && onDismiss ? (
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label={`Dismiss: ${r.title}`}
                  onClick={() => onDismiss(r)}
                >
                  Dismiss
                </Button>
              ) : null}
            </span>
          ),
        }))
        return (
          <section key={group} aria-label={GROUP_LABELS[group]}>
            <h3 className="text-io-ink-3 m-0 mb-1 text-[10.5px] font-medium tracking-[0.06em] uppercase">
              {GROUP_LABELS[group]}
            </h3>
            <List items={items} />
          </section>
        )
      })}
    </div>
  )
}
