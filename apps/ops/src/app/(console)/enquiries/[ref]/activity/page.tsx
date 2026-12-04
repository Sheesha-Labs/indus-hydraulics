import { Banner } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import FollowUpTimeline from '../../../../../components/enquiry/followup/FollowUpTimeline'
import LogFollowUpForm from '../../../../../components/enquiry/followup/LogFollowUpForm'
import HistoryTab from '../../../../../components/history/HistoryTab'
import {
  FOLLOW_UP_FILTERS,
  getFollowUpBoard,
  type FollowUpFilter,
} from '../../../../../data/followup'
import EnquiryTimeline from '../../../../../components/enquiry/EnquiryTimeline'
import { enquiryTimeline } from '../../../../../data/enquiry-timeline'
import { enquiryIdForRef } from '../../../../../data/history'
import { requireOpsUser } from '../../../../../lib/access'
import { parseHistorySearch } from '../../../../../lib/history-params'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'
import ListEmpty from '../../../../../components/states/ListEmpty'

/**
 * Board 113 · the enquiry's Activity tab (T2): Timeline | History. History is S06's RecordHistory over every
 * change on the enquiry and the records under it; Timeline is the dated list of mail, Assistant actions and tasks.
 * (decision) History stays the default view: it is the record of who changed what, which the Owner reads most.
 */
export default async function EnquiriesRefActivityPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/activity`))
  const r = routeParam(enquiryRef, ref)
  const raw = await searchParams
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
  // S22-T02 (board 67): ?view=follow-up is the follow-up board; the default stays the record history (113).
  if (one(raw.view) === 'follow-up') {
    const f = one(raw.f)
    const filter: FollowUpFilter = (FOLLOW_UP_FILTERS as readonly string[]).includes(f ?? '')
      ? (f as FollowUpFilter)
      : 'all'
    const board = await getFollowUpBoard(r, user, filter)
    const base = `/enquiries/${r}/activity?view=follow-up`
    if (!board?.quotation)
      return (
        <div data-built="follow-up">
          <ListEmpty k="enquiry_follow_up" vars={{ ref: r }} />
        </div>
      )
    const q = board.quotation
    return (
      <div data-built="follow-up" className="grid grid-cols-[minmax(0,1fr)_380px] gap-6">
        <div className="flex min-w-0 flex-col gap-4">
          {q.remindersPausedUntil ? (
            <Banner tone="info">Reminders are paused until {q.remindersPausedUntil}.</Banner>
          ) : null}
          {q.superseded ? (
            <Banner tone="warn">
              This quotation was replaced by a revision; follow-up continues on the new one.
            </Banner>
          ) : null}
          {board.unresponsive ? (
            <Banner tone="warn">
              No answer after {board.touches} touches. Call, close as lost, or keep waiting.
            </Banner>
          ) : null}
          {board.items.length <= 1 ? (
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              No follow-up yet.{q.nextTouchAt ? ` The first reminder is due ${q.nextTouchAt}.` : ''}
            </p>
          ) : null}
          <FollowUpTimeline
            board={board}
            filter={filter}
            hrefFor={(v) => (v === 'all' ? base : `${base}&f=${v}`)}
          />
        </div>
        <aside
          aria-label="Log a follow-up"
          className="border-io-line bg-io-card rounded-io-card border p-5"
        >
          <LogFollowUpForm board={board} />
        </aside>
      </div>
    )
  }
  const search = parseHistorySearch(raw)
  const path = `/enquiries/${r}/activity`
  if (search.view === 'timeline') {
    const entries = await enquiryTimeline(r, user)
    if (!entries) notFound()
    return (
      <div data-built="enquiry-timeline" className="flex flex-col gap-3">
        <nav aria-label="Activity view" className="flex gap-3 text-[12.5px]">
          <span aria-current="page" className="font-medium">
            Timeline
          </span>
          <Link
            href={`${path}?view=history` as Route}
            className="io-focus rounded-io-tag text-io-accent hover:underline"
          >
            History
          </Link>
        </nav>
        <EnquiryTimeline entries={entries} />
      </div>
    )
  }
  const enquiryId = await enquiryIdForRef(r)
  return (
    <HistoryTab
      scope={enquiryId ? { subjectType: 'enquiry', subjectId: enquiryId, enquiryId } : null}
      noun="enquiry"
      path={path}
      search={search}
      user={user}
      exportPath={`/api/records/enquiry/${r}/history/export`}
      timeline
    />
  )
}
