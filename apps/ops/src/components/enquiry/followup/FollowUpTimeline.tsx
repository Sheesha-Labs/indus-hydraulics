import { Segmented } from '@indus/ops-ui/controls'
import { Chip } from '@indus/ops-ui/status'
import { Timeline, type TimelineItem } from '@indus/ops-ui/timeline'
import type { FollowUpBoard, FollowUpFilter } from '../../../data/followup'

/**
 * Board 67 · "Since the quotation was sent" (S22-T02): the send, the client's opens, logged touches and thread mail,
 * oldest first, with Next at the end; filter All · Calls · Email · Views (URL state, ?f=).
 */
const LABEL: Record<FollowUpFilter, string> = {
  all: 'All',
  calls: 'Calls',
  email: 'Email',
  views: 'Views',
}

export default function FollowUpTimeline({
  board,
  filter,
  hrefFor,
}: {
  board: FollowUpBoard
  filter: FollowUpFilter
  hrefFor: (f: FollowUpFilter) => string
}) {
  const items: TimelineItem[] = board.items.map((i) => ({
    key: i.key,
    mark: i.kind === 'next' ? 'todo' : 'done',
    date: i.day,
    dateTime: i.at.slice(0, 10),
    title: (
      <span className="flex flex-wrap items-center gap-2">
        {i.title}
        {i.status ? <Chip tone="acc" size="sm" label={`Status · ${i.status}`} /> : null}
      </span>
    ),
    ...(i.detail ? { sub: i.detail } : {}),
  }))
  return (
    <section aria-label="Since the quotation was sent" className="flex min-w-0 flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="m-0 text-[15px] font-medium">Since the quotation was sent</h2>
        <Segmented
          aria-label="Show"
          size="sm"
          value={filter}
          options={(['all', 'calls', 'email', 'views'] as const).map((f) => ({
            value: f,
            label: LABEL[f],
          }))}
          hrefFor={hrefFor}
        />
      </div>
      <Timeline aria-label="Follow-up timeline" items={items} />
    </section>
  )
}
