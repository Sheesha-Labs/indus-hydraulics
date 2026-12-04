import { Segmented } from '@indus/ops-ui/controls'
import { PageHeader } from '@indus/ops-ui/shell'
import { T1Index } from '@indus/ops-ui/templates'
import type { Route } from 'next'
import Link from 'next/link'
import MarkAllRead from '../../../components/notifications/MarkAllRead'
import NotificationsHistory from '../../../components/notifications/NotificationsHistory'
import { notificationsPage, notificationsParams } from '../../../data/notifications'
import { requireOpsUser } from '../../../lib/access'
import { signInFor } from '../../../lib/page-access'
import ListEmpty from '../../../components/states/ListEmpty'

const TAB_WORD = { all: 'All', needs_you: 'Needs you', done_for_you: 'Done for you' } as const

/**
 * Notifications (S30-T01, board 180's history): the same rows as the bell's panel, every tab, 50 a page on a
 * keyset. No primary: "Mark all read" is secondary.
 */
export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireOpsUser().catch(signInFor('/notifications'))
  const sp = notificationsParams.parse(await searchParams)
  const feed = await notificationsPage(user.id, sp)
  const href = (tab: string, cursor?: string | null) => {
    const p = new URLSearchParams()
    if (tab !== 'all') p.set('tab', tab)
    if (cursor) p.set('cursor', cursor)
    const s = p.toString()
    return (s ? `/notifications?${s}` : '/notifications') as Route
  }
  return (
    <T1Index
      header={
        <PageHeader
          crumb="Today"
          title="Notifications"
          actions={<MarkAllRead disabled={feed.unread === 0} />}
          filters={
            <Segmented
              aria-label="Notification tabs"
              value={sp.tab}
              options={(['all', 'needs_you', 'done_for_you'] as const).map((t) => ({
                value: t,
                label: TAB_WORD[t],
                count: feed.counts[t],
              }))}
              hrefFor={(t) => href(t)}
            />
          }
        />
      }
    >
      <div data-built="notifications" className="flex max-w-[860px] flex-col gap-4">
        <NotificationsHistory
          rows={feed.rows}
          {...(!sp.cursor && sp.tab === 'all' ? { empty: <ListEmpty k="notifications" /> } : {})}
          emptyText={
            sp.cursor
              ? 'Nothing older.'
              : 'Nothing new. Notifications resolve themselves when the thing is done.'
          }
        />
        <nav aria-label="Pages" className="flex gap-4 text-[13px]">
          {sp.cursor ? (
            <Link href={href(sp.tab)} className="io-focus rounded-io-tag text-io-accent">
              ← Newest
            </Link>
          ) : null}
          {feed.nextCursor ? (
            <Link
              href={href(sp.tab, feed.nextCursor)}
              className="io-focus rounded-io-tag text-io-accent"
            >
              Older →
            </Link>
          ) : null}
        </nav>
      </div>
    </T1Index>
  )
}
