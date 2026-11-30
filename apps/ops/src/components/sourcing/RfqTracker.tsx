import { RECIPIENT_STATUSES, RECIPIENT_STATUS_WORD } from '@indus/ops-core'
import { Choices, Segmented } from '@indus/ops-ui/controls'
import { Chip } from '@indus/ops-ui/status'
import { DataTable, type Column } from '@indus/ops-ui/table'
import type { Route } from 'next'
import Link from 'next/link'
import type { RfqTracker as Tracker, TrackerFilter, TrackerRow } from '../../data/rfq-tracker'
import RfqsLive from './RfqsLive'

/**
 * Board 137 · the supplier RFQ tracker: filter chips (links, URL state), the opened-tracking note, one table of
 * every supplier on every RFQ with the ref and group on each RFQ's first row, a row opening the supplier's thread
 * in Mail, and the legend of every status. Refreshes on the enquiry's RFQs live key.
 */
interface RfqTrackerProps {
  tracker: Tracker
  /** S14-T02: the Chasing view replaces the table (board 138). */
  view?: 'tracker' | 'chasing'
  children?: React.ReactNode
  /** S14-T04: board 141 states (limit, mailbox down, a failed send, all regretted). */
  banners?: React.ReactNode
}

const FILTER_LABEL: Record<TrackerFilter, string> = {
  all: 'All',
  'needs-you': 'Needs you',
  waiting: 'Waiting',
  quoted: 'Quoted',
}

const columns: Column<TrackerRow>[] = [
  {
    key: 'supplier',
    label: 'Ref · supplier',
    type: 'ref',
    value: (r) => (
      <>
        {r.groupLabel ? (
          <span className="text-io-accent block text-[11.5px] leading-[1.5] font-normal">
            {r.groupLabel}
          </span>
        ) : null}
        <span className="text-io-ink block font-medium">{r.supplier ?? '—'}</span>
      </>
    ),
    href: (r) => (r.threadId ? `/mail/all/${r.threadId}` : undefined),
  },
  {
    key: 'status',
    label: 'Status',
    type: 'text',
    value: (r) =>
      r.status ? (
        <Chip family="recipient" status={r.word} label={r.chipLabel} />
      ) : (
        <Chip family="recipient" status="Draft" />
      ),
  },
  { key: 'lines', label: 'Lines', type: 'text', value: (r) => r.lines },
  { key: 'replyBy', label: 'Reply by', type: 'muted', value: (r) => r.replyBy },
  { key: 'chasers', label: 'Chasers', type: 'text', value: (r) => r.chasers },
  { key: 'last', label: 'Last message', type: 'muted', value: (r) => r.lastMessage },
]

export default function RfqTracker({
  tracker,
  view = 'tracker',
  children,
  banners = null,
}: RfqTrackerProps) {
  const base = `/enquiries/${tracker.enquiryRef}/rfqs`
  const hrefFor = (f: TrackerFilter) => (f === 'all' ? base : `${base}?filter=${f}`)
  const views = (
    <Segmented<'tracker' | 'chasing'>
      aria-label="View"
      size="sm"
      value={view}
      options={[
        { value: 'tracker', label: 'Tracker' },
        { value: 'chasing', label: 'Chasing' },
      ]}
      hrefFor={(v) => (v === 'chasing' ? `${base}?view=chasing` : base)}
    />
  )
  if (view === 'chasing')
    return (
      <div data-built="enquiry-rfqs" className="flex flex-col gap-4">
        <RfqsLive enquiryRef={tracker.enquiryRef} />
        {banners}
        <div className="flex items-center justify-between gap-4">{views}</div>
        {children}
      </div>
    )
  return (
    <div data-built="enquiry-rfqs" className="flex flex-col gap-4">
      <RfqsLive enquiryRef={tracker.enquiryRef} />
      {banners}
      <div className="flex items-center justify-between gap-4">
        {views}
        <Choices
          aria-label="Show"
          value={tracker.filter}
          options={(Object.keys(FILTER_LABEL) as TrackerFilter[]).map((f) => ({
            value: f,
            label: `${FILTER_LABEL[f]} ${tracker.counts[f]}`,
          }))}
          hrefFor={hrefFor}
        />
        <Link
          href={'/settings/sending' as Route}
          className="io-focus rounded-io-tag text-io-ink-3 hover:text-io-ink text-[12px]"
        >
          Opened tracking: {tracker.openedTracking ? 'on' : 'off'} (Mailboxes › Sending rules)
        </Link>
      </div>
      <DataTable
        caption="Supplier RFQs"
        gridClass="grid-cols-[minmax(0,1.1fr)_160px_80px_90px_80px_minmax(0,1fr)]"
        columns={columns}
        rows={tracker.rows}
        rowKey={(r) => r.key}
        rowTone={(r) => (r.notCounted ? 'mute' : undefined)}
        empty={
          <p className="text-io-ink-3 px-4 py-6 text-[13px]">
            {tracker.total === 0
              ? 'No RFQs yet. Draft them from the Suppliers tab.'
              : 'Nothing under this filter.'}
          </p>
        }
      />
      <div className="text-io-ink-3 flex flex-wrap items-center gap-1.5 text-[12px]">
        <span className="mr-1">Every status:</span>
        <ul className="contents">
          {RECIPIENT_STATUSES.map((s) => (
            <li key={s} className="flex">
              <Chip tone="n" label={RECIPIENT_STATUS_WORD[s]} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
