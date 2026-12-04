import { formatDate, formatTime } from '@indus/ops-ui/format'
import { EmptyState } from '@indus/ops-ui/states'
import type { Route } from 'next'
import Link from 'next/link'
import type { TimelineEntry } from '../../data/enquiry-timeline'

/** Board 113 · Timeline: one dated list of the enquiry's mail, the Assistant's actions and tasks, newest first. */
const KIND: Record<TimelineEntry['kind'], string> = {
  mail_in: 'Mail in',
  mail_out: 'Mail out',
  action: 'Assistant',
  task: 'Task',
}

export default function EnquiryTimeline({ entries }: { entries: TimelineEntry[] }) {
  if (!entries.length)
    return (
      <EmptyState
        title="Nothing on the timeline yet"
        text="Mail linked to this enquiry, the Assistant’s actions and tasks appear here as they happen."
        align="left"
      />
    )
  return (
    <ol
      data-part="enquiry-timeline"
      className="rounded-io-card border-io-line bg-io-card m-0 flex list-none flex-col border p-0"
    >
      {entries.map((e) => (
        <li
          key={e.key}
          className="border-io-line grid grid-cols-[110px_90px_minmax(0,1fr)] gap-3 border-b px-4 py-2.5 text-[12.5px] last:border-b-0"
        >
          <span className="text-io-ink-3 tabular-nums">
            {formatDate(e.at)} · {formatTime(e.at)}
          </span>
          <span className="text-io-ink-3">{KIND[e.kind]}</span>
          <span className="flex min-w-0 flex-col">
            {e.href ? (
              <Link
                href={e.href as Route}
                className="io-focus rounded-io-tag text-io-ink truncate font-medium hover:underline"
              >
                {e.title}
              </Link>
            ) : (
              <span className="truncate font-medium">{e.title}</span>
            )}
            {e.sub ? <span className="text-io-ink-3 truncate">{e.sub}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  )
}
