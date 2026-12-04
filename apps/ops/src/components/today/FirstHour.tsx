import { etaText } from '@indus/ops-core'
import { ProgressBar } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import type { FirstHourView } from '../../server/onboarding/first-hour'
import { CloseFirstHour, UseThisOne } from './FirstHourButtons'

const CARD = 'rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-6 py-5'
const DAY = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
})

/** Board 224 "Try it now": three emails from the Owner's own history; nothing is sent to anyone. */
export function TryItNow({ v }: { v: FirstHourView }) {
  const picked = v.walkthrough?.messageId ?? null
  return (
    <section data-part="try-it-now" className={CARD}>
      <span className="io-eyebrow">Try it now</span>
      <h2 className="m-0 text-[18px] leading-[1.35] font-medium">
        Forward any client enquiry to the console, and watch the Assistant set it up.
      </h2>
      <p className="text-io-ink-3 m-0 text-[12.5px]">Pick one below. Nothing is sent to anyone.</p>
      {v.candidates.length ? (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {v.candidates.map((c, i) => {
            const on = picked ? c.messageId === picked : i === 0
            return (
              <li
                key={c.messageId}
                className={`rounded-io-card flex items-center justify-between gap-3 border px-4 py-3 ${on ? 'border-io-accent bg-io-accent-faint' : 'border-io-line'}`}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-[13px]">
                    {c.contact} · {c.subject}
                  </span>
                  <span className="text-io-ink-3 text-[12px]">
                    {c.mailbox} · {DAY.format(new Date(c.receivedAt))}
                  </span>
                </span>
                {picked ? (
                  on ? (
                    <span className="text-io-accent text-[12.5px] font-medium">
                      In the walk-through
                    </span>
                  ) : null
                ) : (
                  <UseThisOne messageId={c.messageId} primary={on} />
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-io-ink-2 m-0 text-[12.5px]">
          No client enquiries in the last 90 days yet. They appear here as your history comes in.
        </p>
      )}
    </section>
  )
}

/** Board 224 walk-through: the four steps from data, the current one marked, the tooltip on the Owner's turn. */
export function WalkthroughCard({ w }: { w: NonNullable<FirstHourView['walkthrough']> }) {
  return (
    <section data-part="walkthrough" className={CARD}>
      <span className="flex items-center justify-between gap-2">
        <span className="io-eyebrow">Walk-through{w.enquiryRef ? ` · ${w.enquiryRef}` : ''}</span>
        <span className="text-io-ink-3 text-[12.5px]">Step {Math.min(4, w.current)} of 4</span>
      </span>
      <ol className="m-0 flex list-none flex-col p-0">
        {w.steps.map((s) => (
          <li key={s.n} className="border-io-line flex items-start gap-3 border-t py-3.5">
            <span
              aria-hidden="true"
              className={`grid size-6 flex-none place-items-center rounded-full text-[11.5px] ${s.done ? 'bg-io-accent text-white' : s.n === w.current ? 'bg-io-navy text-white' : 'border-io-stroke text-io-ink-2 border'}`}
            >
              {s.done ? '✓' : s.n}
            </span>
            <span className="flex flex-col">
              <span className="text-[13px]">
                <span className="sr-only">
                  {s.done ? 'Done: ' : s.n === w.current ? 'Now: ' : 'Next: '}
                </span>
                {s.title}
              </span>
              <span className="text-io-ink-3 text-[12px]">{s.sub}</span>
            </span>
          </li>
        ))}
      </ol>
      {w.tooltip ? (
        <p
          role="note"
          className="bg-io-navy rounded-io-ctl m-0 w-fit max-w-[300px] px-3.5 py-2.5 text-[12.5px] text-white"
        >
          {w.tooltip}
        </p>
      ) : null}
      <span className="flex gap-3">
        {w.current === 4 ? (
          <Link
            href={'/review' as Route}
            className="text-io-accent io-focus rounded-io-tag text-[12.5px]"
          >
            Open Review
          </Link>
        ) : null}
        <CloseFirstHour what="walkthrough" />
      </span>
    </section>
  )
}

/** Board 224 rail: the history import's progress. */
export function ImportProgressCard({ v }: { v: FirstHourView }) {
  const eta = v.state.etaMinutes
  return (
    <section className={CARD}>
      <span className="flex items-center justify-between">
        <span className="io-eyebrow">Bringing in your history</span>
        <span className="text-io-ink-3 text-[12.5px] tabular-nums">
          {v.import ? `${v.import.percent}%` : 'Not started'}
        </span>
      </span>
      {v.import ? (
        <>
          <ProgressBar value={v.import.percent} total={100} valueText={`${v.import.percent}%`} />
          <span className="text-io-ink-2 text-[12.5px]">
            Finding companies · {v.import.clients.toLocaleString('en-US')} clients and{' '}
            {v.import.suppliers.toLocaleString('en-US')} suppliers so far.
            {eta ? ` About ${etaText(eta)} left.` : ''}
          </span>
        </>
      ) : (
        <span className="text-io-ink-2 text-[12.5px]">
          Bring in the last months of mail to fill clients and suppliers.
        </span>
      )}
      <Link
        href={'/history-import' as Route}
        className="text-io-accent io-focus rounded-io-tag w-fit text-[12.5px]"
      >
        Open import
      </Link>
    </section>
  )
}

/** Board 224 rail: what the Assistant will do, each linking to its Autopilot row. */
export function AssistantWillDo() {
  const rows = [
    'Read every enquiry that reaches sales@ and set it up with its lines',
    'Write to suppliers from purchase@ and chase them politely until they reply',
    'Capture their quotes and draft your quotation; you approve before anything goes to a client',
  ]
  return (
    <section className={CARD}>
      <span className="io-eyebrow">What the Assistant will do for you</span>
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map((r) => (
          <li
            key={r}
            className="border-io-line flex items-start justify-between gap-3 border-t py-3 text-[12.5px]"
          >
            <span>{r}</span>
            <Link
              href={'/assistant/autopilot' as Route}
              className="text-io-accent io-focus rounded-io-tag whitespace-nowrap"
            >
              Autopilot ↗
            </Link>
          </li>
        ))}
      </ul>
      <CloseFirstHour what="checklist" />
    </section>
  )
}
