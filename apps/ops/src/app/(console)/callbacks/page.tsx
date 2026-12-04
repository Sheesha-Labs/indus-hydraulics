import type { Route } from 'next'
import Link from 'next/link'
import { ButtonLink } from '@indus/ops-ui/controls'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip } from '@indus/ops-ui/status'
import { T4Review } from '@indus/ops-ui/templates'
import AfterCallForm from '../../../components/callbacks/AfterCallForm'
import CallbackQueueTable from '../../../components/callbacks/CallbackQueueTable'
import ReviewCardClient from '../../../components/review/ReviewCardClient'
import {
  CALLBACK_TABS,
  getCallbackQueue,
  TAB_LABEL,
  type CallbackTab,
} from '../../../data/callbacks'
import { requireOpsUser } from '../../../lib/access'
import { signInFor } from '../../../lib/page-access'
import ListEmpty from '../../../components/states/ListEmpty'

/**
 * /callbacks · Call-back queue (S19-T04, board 234; T4). Reached from Today, not from the sidebar. The tabs, the
 * queue with each promise counting down, and on the right the selected call-back: the reminder as it reaches the
 * Owner, the call note and outcome, the "After the call" card when the Assistant drafted the follow-up, and the
 * statuses. A call-back merged into an RFQ opens its enquiry.
 */
const STATUSES = ['New', 'Called', 'Became enquiry', 'Lead', 'Closed', 'Spam'] as const

export default async function CallbacksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireOpsUser().catch(signInFor('/callbacks'))
  const sp = await searchParams
  const tab = (CALLBACK_TABS as readonly string[]).includes(String(sp.tab))
    ? (sp.tab as CallbackTab)
    : 'open'
  const item = typeof sp.item === 'string' && /^[0-9a-f-]{36}$/.test(sp.item) ? sp.item : null
  const q = await getCallbackQueue(user, { tab, item })
  const href = (t: CallbackTab, id?: string) =>
    `/callbacks?tab=${t}${id ? `&item=${id}` : ''}` as Route
  const s = q.selected

  return (
    <T4Review
      variant="single-approver"
      detailLabel="Call-back queue"
      sideLabel="Selected call-back"
      header={<PageHeader crumb="Call-backs" title="Call-back queue" meta={q.deskHours} />}
      detail={
        <div data-built="callback-queue" className="flex flex-col gap-4">
          <nav aria-label="Call-back status" className="flex flex-wrap gap-2">
            {CALLBACK_TABS.map((t) => (
              <Link
                key={t}
                href={href(t)}
                aria-current={t === tab ? 'page' : undefined}
                className={`rounded-io-pill io-focus border px-3.5 py-1.5 text-[13px] ${
                  t === tab
                    ? 'bg-io-navy text-io-card border-io-navy'
                    : 'bg-io-card border-io-stroke text-io-ink'
                }`}
              >
                {TAB_LABEL[t]}
                {t === 'open' ? ` ${q.counts.open}` : ''}
              </Link>
            ))}
          </nav>
          {Object.values(q.counts).every((n) => !n) ? (
            <ListEmpty k="callbacks" />
          ) : (
            <CallbackQueueTable
              rows={q.rows}
              selectedId={s?.id ?? null}
              hrefFor={(id) => href(tab, id)}
            />
          )}
          <section
            aria-label="On Today"
            className="bg-io-card border-io-line rounded-io-card flex items-center justify-between gap-4 border px-5 py-4"
          >
            <div className="flex flex-col gap-1.5">
              <p className="io-eyebrow m-0">On Today</p>
              <p className="m-0 text-[13px]">
                <span className="font-medium">Call-backs · {q.onToday.due} open</span>
                {q.onToday.line ? ` · ${q.onToday.line}` : ''}
              </p>
            </div>
            <ButtonLink href="/today" size="sm">
              Open Today
            </ButtonLink>
          </section>
        </div>
      }
      side={
        <div className="flex flex-col gap-4">
          {s ? (
            <>
              {s.open ? (
                <section
                  aria-label="Reminder"
                  className="bg-io-card border-io-bad-solid rounded-io-card flex flex-col gap-2 border p-5"
                >
                  <p className="flex items-center justify-between gap-2">
                    <span className="io-eyebrow">Reminder · 15 minutes before</span>
                    {s.push.sentLabel ? <Chip tone="bad" label={s.push.sentLabel} /> : null}
                  </p>
                  <p className="m-0 text-[13px] leading-[1.5]">{s.push.title}</p>
                  <p className="text-io-ink-3 m-0 text-[12px]">
                    In-app and by email to the Owner; again at the promise if not called.
                  </p>
                </section>
              ) : null}
              {s.card ? (
                <ReviewCardClient
                  card={s.card}
                  editing={false}
                  editHref={`/review?card=${s.card.ref}&edit=1`}
                  closeEditHref={href(tab, s.id)}
                  conflictHref={`/review?card=${s.card.ref}`}
                  locked={false}
                />
              ) : null}
              <section
                aria-label="Call-back"
                className="bg-io-card border-io-line rounded-io-card flex flex-col gap-3 border p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-col gap-0.5">
                    <h2 className="m-0 text-[15px] font-medium">
                      {s.name}
                      {s.company ? ` · ${s.company}` : ''}
                    </h2>
                    <p className="text-io-ink-3 m-0 text-[12.5px]">
                      {s.category} · {s.pagePath} · requested {s.requested} · due {s.dueLabel}
                    </p>
                  </div>
                  <Chip tone={s.open ? 'acc' : 'n'} label={s.statusWord} />
                </div>
                <p className="m-0 text-[13px]">
                  <a
                    href={`tel:${s.phone}`}
                    className="text-io-accent io-focus rounded-io-tag tabular-nums underline underline-offset-2"
                  >
                    {s.phone}
                  </a>
                  {' · '}
                  {s.email}
                  {s.noAnswerCount
                    ? ` · ${s.noAnswerCount} missed ${s.noAnswerCount === 1 ? 'try' : 'tries'}`
                    : ''}
                </p>
                {s.description ? (
                  <p className="text-io-ink-2 m-0 text-[13px] leading-[1.5]">{s.description}</p>
                ) : null}
                {s.enquiryRef && s.open ? (
                  <p
                    role="status"
                    className="bg-io-accent-tint text-io-ink-2 rounded-io-ctl m-0 px-3.5 py-2.5 text-[12.5px]"
                  >
                    Merged: the call-back is attached to{' '}
                    <Link
                      href={`/enquiries/${s.enquiryRef}` as Route}
                      className="text-io-accent io-focus rounded-io-tag underline underline-offset-2"
                    >
                      {s.enquiryRef}
                    </Link>{' '}
                    and the call opens the enquiry.
                  </p>
                ) : s.enquiryRef ? (
                  <p className="m-0 text-[13px]">
                    {s.merged ? 'Merged with ' : 'Enquiry '}
                    <Link
                      href={`/enquiries/${s.enquiryRef}` as Route}
                      className="text-io-accent io-focus rounded-io-tag underline underline-offset-2"
                    >
                      {s.enquiryRef}
                    </Link>
                  </p>
                ) : null}
                {s.leadRef ? <p className="m-0 text-[13px]">Lead {s.leadRef}</p> : null}
                {s.notes ? (
                  <div className="bg-io-fill rounded-io-ctl flex flex-col gap-1 px-3.5 py-3">
                    <p className="io-eyebrow text-io-ink-2 m-0">Call note</p>
                    <p className="m-0 text-[13px] leading-[1.5] whitespace-pre-line">{s.notes}</p>
                  </div>
                ) : null}
                {s.open ? <AfterCallForm id={s.id} /> : null}
              </section>
            </>
          ) : (
            <p className="text-io-ink-3 m-0 text-[12.5px]">No call-back selected.</p>
          )}
          <section
            aria-label="Statuses"
            className="bg-io-card border-io-line rounded-io-card flex flex-col gap-2.5 border p-5"
          >
            <p className="io-eyebrow m-0">Statuses</p>
            <p className="m-0 flex flex-wrap items-center gap-1.5">
              {STATUSES.map((w) => (
                <Chip key={w} tone="n" label={w} />
              ))}
            </p>
            <p className="text-io-ink-3 m-0 text-[12px]">Call outcome logged on the call-back.</p>
          </section>
        </div>
      }
    />
  )
}
