import { Banner } from '@indus/ops-ui/status'
import { EmptyState } from '@indus/ops-ui/states'
import FollowUpTimeline from '../../../../../components/enquiry/followup/FollowUpTimeline'
import LogFollowUpForm from '../../../../../components/enquiry/followup/LogFollowUpForm'
import HistoryTab from '../../../../../components/history/HistoryTab'
import {
  FOLLOW_UP_FILTERS,
  getFollowUpBoard,
  type FollowUpFilter,
} from '../../../../../data/followup'
import Arrives from '../../../../../components/skeleton/Arrives'
import { enquiryIdForRef } from '../../../../../data/history'
import { requireOpsUser } from '../../../../../lib/access'
import { parseHistorySearch } from '../../../../../lib/history-params'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 113 · the enquiry's Activity tab (T2): Timeline | History. History is S06's RecordHistory over every
 * change on the enquiry and the records under it. (decision) History is the default view until S09 builds
 * the Timeline, so the tab never opens on a placeholder; S09 flips the default.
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
          <EmptyState
            title="No quotation sent yet"
            text="Follow-up starts once a quotation has been sent to the client."
            align="left"
          />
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
    return (
      <Arrives
        sprint="S09"
        what="Board 113: the enquiry’s timeline of mail, tasks and decisions."
      />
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
