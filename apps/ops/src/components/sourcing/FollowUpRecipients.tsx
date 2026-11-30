import type { RfqMessagesPreview } from '@indus/ops-core'
import type { Route } from 'next'
import Link from 'next/link'

/**
 * Who gets a follow-up (S14: boards 138, 139, 140, 64): one row per supplier with why they get it, when it leaves in
 * their zone (with Dubai), a link to their thread, and a row whose identifier check has not passed called out. A
 * supplier on leave is marked "–" with the day it goes. Untouched RFQs are listed under the rows.
 */
export default function FollowUpRecipients({
  messages,
  title = 'Who gets it',
}: {
  messages: RfqMessagesPreview
  title?: string
}) {
  const shortDate = (d: string) =>
    new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      new Date(`${d.slice(0, 10)}T00:00:00Z`)
    )
  return (
    <section
      data-part="follow-up-recipients"
      aria-label={title}
      className="rounded-io-card border-io-line bg-io-card flex flex-col border px-5 py-4"
    >
      <h2 className="io-eyebrow m-0 mb-1">{title}</h2>
      <ul className="m-0 flex list-none flex-col p-0">
        {messages.rows.map((r) => {
          const away = !!r.deferredUntil && messages.variant !== 'chase'
          return (
            <li
              key={r.recipientId}
              className="border-io-line flex items-start gap-3 border-t py-3 first:border-t-0"
            >
              <span
                role="img"
                aria-label={away ? 'Later' : r.passed ? 'Gets it' : 'Check not passed'}
                className={`${away ? 'bg-io-paper text-io-ink-3' : r.passed ? 'bg-io-ok-tint text-io-ok' : 'bg-io-bad-tint text-io-bad'} rounded-io-pill grid size-5 flex-none place-items-center text-[11px] font-semibold`}
              >
                {away ? '–' : r.passed ? '✓' : '!'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="text-io-ink block text-[13px] font-medium">{r.supplier}</span>
                <span className="text-io-ink-3 block text-[12.5px]">
                  {away
                    ? `Out of office; sent when back on ${shortDate(r.deferredUntil!)}`
                    : (r.note ?? r.sendLabel)}
                </span>
                {r.passed ? null : (
                  <span className="text-io-bad block text-[12px]">{r.reason}</span>
                )}
              </span>
              {r.threadId ? (
                <Link
                  href={`/mail/all/${r.threadId}` as Route}
                  className="text-io-accent hover:text-io-accent-hover io-focus rounded-io-tag flex-none text-[12.5px]"
                >
                  Thread
                </Link>
              ) : null}
            </li>
          )
        })}
      </ul>
      {messages.untouched.length ? (
        <p className="text-io-ink-3 m-0 mt-2 text-[12.5px]">
          {messages.untouched.length === 1 ? 'Group' : 'Groups'}{' '}
          {messages.untouched.map((r) => r.split('-').pop()).join(', ')}{' '}
          {messages.untouched.length === 1 ? 'is' : 'are'} untouched: no message.
        </p>
      ) : null}
    </section>
  )
}
