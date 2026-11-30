import type { RfqMessagesPreview } from '@indus/ops-core'
import type { Route } from 'next'
import Link from 'next/link'
import FollowUpRecipients from '../../sourcing/FollowUpRecipients'

/**
 * Boards 139 and 140 · the rail beside an RFQ update or withdrawal card (S14-T03/T04; the card stays in the Review
 * stream, as boards 105 and 125): what prompted it (the client's email, with its thread), who gets a message and
 * why, the RFQs untouched, and what changes when it goes.
 */
const card = 'rounded-io-card border-io-line bg-io-card flex flex-col gap-2 border px-5 py-4'

export default function RfqFollowUpPanel({ m }: { m: RfqMessagesPreview }) {
  return (
    <div data-built="review-follow-up-panel" className="flex flex-col gap-4">
      {m.cause ? (
        <section aria-label={m.variant === 'withdraw' ? 'Why' : 'Client change'} className={card}>
          <header className="flex items-center justify-between gap-3">
            <h2 className="io-eyebrow m-0">{m.variant === 'withdraw' ? 'Why' : m.cause.label}</h2>
            {m.cause.href ? (
              <Link
                href={m.cause.href as Route}
                className="text-io-accent hover:text-io-accent-hover io-focus rounded-io-tag text-[12.5px]"
              >
                Email
              </Link>
            ) : null}
          </header>
          {m.variant === 'withdraw' ? (
            <p className="text-io-ink m-0 text-[13px]">{m.cause.label}</p>
          ) : null}
          {m.cause.quote ? (
            <blockquote className="bg-io-paper rounded-io-ctl text-io-ink-2 m-0 px-3.5 py-3 text-[13px]">
              “{m.cause.quote}”
            </blockquote>
          ) : null}
        </section>
      ) : null}
      {m.answer ? (
        <section aria-label="The answer" className={card}>
          <h2 className="io-eyebrow m-0">The answer · as every supplier gets it</h2>
          <p className="bg-io-paper rounded-io-ctl text-io-ink m-0 px-3.5 py-3 text-[13px] whitespace-pre-line">
            {m.answer}
          </p>
        </section>
      ) : null}
      {m.rows.length ? <FollowUpRecipients messages={m} /> : null}
      {m.effect.length ? (
        <section aria-label="Effect" className={card}>
          <h2 className="io-eyebrow m-0">Effect</h2>
          <ul className="m-0 flex list-none flex-col p-0">
            {m.effect.map((e) => (
              <li
                key={e}
                className="text-io-ink-2 border-io-line border-t py-2 text-[13px] first:border-t-0"
              >
                {e}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
