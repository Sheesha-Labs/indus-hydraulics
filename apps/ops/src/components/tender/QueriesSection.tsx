import { fmtClock, fmtDayMonth } from '@indus/ops-core'
import { Chip } from '@indus/ops-ui/status'
import { DataTable, type Column } from '@indus/ops-ui/table'
import type { Route } from 'next'
import Link from 'next/link'
import type { TenderQueriesView, TqRow } from '../../data/tender-queries'
import TqActions from './TqActions'
import { NewTqDialog, RecordAnswerDialog } from './TqDialogs'

/**
 * Board 174 · Technical queries (S32-T03): the TQ log (ref, line and question, who raised it, raised, the answer
 * and its effect or the status), the deadline note, and the selected TQ in the buyer's format with "Copy text"
 * (the one primary) and "Mark posted". Supplier names show here only: the buyer's text never carries one.
 */
const CHANNEL = { portal: 'Portal', email: 'Email', hand: 'By hand' } as const

export default function QueriesSection({
  v,
  selectedRef,
  editable,
}: {
  v: TenderQueriesView
  selectedRef: string | null
  editable: boolean
}) {
  const sel =
    v.rows.find((r) => r.ref === selectedRef) ??
    v.rows.find((r) => r.status === 'draft') ??
    v.rows.find((r) => r.status === 'posted') ??
    v.rows.at(-1) ??
    null
  const columns: Column<TqRow>[] = [
    {
      key: 'ref',
      label: 'TQ',
      type: 'text',
      value: (r) => (
        <Link
          href={`/enquiries/${v.enquiryRef}/tender/queries?tq=${r.ref}` as Route}
          scroll={false}
          className="io-focus rounded-io-tag text-io-ink font-medium hover:underline"
          aria-current={sel?.id === r.id ? 'true' : undefined}
        >
          {r.ref}
        </Link>
      ),
    },
    {
      key: 'question',
      label: 'Question',
      type: 'text',
      value: (r) => (r.lineNo ? `Line ${r.lineNo} · ${r.question}` : r.question),
    },
    { key: 'origin', label: 'Raised by', type: 'muted', value: (r) => r.originLabel },
    { key: 'raised', label: 'Raised', type: 'muted', value: (r) => fmtDayMonth(r.raisedAt) },
    {
      key: 'answer',
      label: 'Answer',
      type: 'text',
      value: (r) =>
        r.status === 'answered' ? (
          r.answer
        ) : r.status === 'posted' ? (
          <Chip tone="warn" label="Pending" />
        ) : (
          <Chip tone="n" label={r.blocked ? 'Blocked' : 'Draft'} />
        ),
      sub: (r) =>
        r.status === 'answered'
          ? (r.effectNote ?? undefined)
          : r.status === 'posted'
            ? '—'
            : undefined,
    },
  ]
  const posted = v.rows.filter((r) => r.postedAt)
  const lastPosted = posted.length
    ? new Date(Math.max(...posted.map((r) => r.postedAt!.getTime())))
    : null
  const n = v.rows.length
  const words = ['none', 'one', 'both', 'all three', 'all four', 'all five']
  return (
    <div data-built="tender-queries" className="grid grid-cols-[minmax(0,1fr)_420px] gap-5">
      <div className="flex min-w-0 flex-col gap-3">
        {editable ? (
          <div className="flex justify-end">
            <NewTqDialog enquiryRef={v.enquiryRef} lines={v.lines} />
          </div>
        ) : null}
        <section
          aria-label="Technical queries"
          className="rounded-io-card border-io-line bg-io-card overflow-hidden border"
        >
          <DataTable
            caption="Technical queries"
            bare
            hover={false}
            gridClass="grid-cols-[80px_minmax(0,1.6fr)_150px_80px_minmax(0,1.3fr)]"
            columns={columns}
            rows={v.rows}
            rowKey={(r) => r.id}
            {...(sel ? { selectedKey: sel.id } : {})}
            empty={
              <p className="text-io-ink-3 m-0 px-[14px] py-6 text-[12.5px]">
                No technical queries yet. Supplier questions on this tender’s RFQs appear here as
                TQs.
              </p>
            }
          />
        </section>
        {v.tqDeadline && v.deadline === 'passed' ? (
          <p className="text-io-ink-3 m-0 text-[12px]">
            TQ deadline was {fmtDayMonth(v.tqDeadline)} {fmtClock(v.tqDeadline)}
            {lastPosted && posted.length === n
              ? `; ${n === 1 ? 'it was' : `${words[n] ?? `all ${n}`} were`} posted at ${fmtClock(lastPosted)}.`
              : `; ${n - posted.length} not posted.`}
          </p>
        ) : v.tqDeadline ? (
          <p className="text-io-ink-3 m-0 text-[12px]">
            TQ deadline {fmtDayMonth(v.tqDeadline)} {fmtClock(v.tqDeadline)}
            {v.deadline === 'due_soon' ? ' · within a day' : ''}.
          </p>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        {sel ? (
          <section
            aria-labelledby="tq-format"
            className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="tq-format" className="io-eyebrow">
                {sel.ref} · Buyer’s format
              </h2>
              <Chip tone="n" label={CHANNEL[sel.channel as keyof typeof CHANNEL] ?? sel.channel} />
            </div>
            {sel.blocked ? (
              <p
                role="alert"
                className="bg-io-bad-tint text-io-bad rounded-io-ctl m-0 px-3 py-2.5 text-[12.5px]"
              >
                {sel.blocked}
              </p>
            ) : sel.buyerText ? (
              <p className="border-io-line bg-io-paper rounded-io-ctl text-io-ink m-0 border px-[14px] py-3 text-[13px]">
                {sel.buyerText}
              </p>
            ) : (
              <p className="text-io-ink-3 m-0 text-[12.5px]">
                The Assistant is drafting the buyer’s text.
              </p>
            )}
            <p className="text-io-ink-3 m-0 text-[12px]">
              {sel.origin === 'supplier'
                ? `Drafted by the Assistant from ${sel.supplierShort ?? 'a supplier'}’s reply, with no supplier name. `
                : sel.origin === 'buyer'
                  ? 'Raised by the buyer. '
                  : 'Drafted by the Assistant from our question. '}
              {sel.channel === 'email'
                ? 'Approve its card in Review to send it from sales@.'
                : 'Post it on the portal and mark it posted.'}
            </p>
            {v.deadline === 'passed' && sel.status === 'draft' ? (
              <p className="bg-io-warn-tint text-io-warn rounded-io-ctl m-0 px-3 py-2 text-[12px]">
                TQ deadline passed; the buyer may not answer.
              </p>
            ) : null}
            {editable && sel.status === 'draft' && sel.buyerText && !sel.blocked ? (
              <TqActions
                enquiryRef={v.enquiryRef}
                tqId={sel.id}
                version={sel.version}
                text={sel.buyerText}
                canPost={sel.channel !== 'email'}
              />
            ) : null}
          </section>
        ) : null}
        <section
          aria-labelledby="tq-answered"
          className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2.5 border px-[18px] py-4"
        >
          <h2 id="tq-answered" className="io-eyebrow">
            When answered
          </h2>
          <p className="text-io-ink-2 m-0 text-[12.5px]">
            The line spec is updated and the change goes to affected suppliers in their threads.
          </p>
          {editable && sel && (sel.status === 'posted' || sel.status === 'pending') ? (
            <div>
              <RecordAnswerDialog
                enquiryRef={v.enquiryRef}
                tqId={sel.id}
                tqRef={sel.ref}
                version={sel.version}
                onLine={sel.lineNo !== null}
              />
            </div>
          ) : null}
        </section>
      </div>
    </div>
  )
}
