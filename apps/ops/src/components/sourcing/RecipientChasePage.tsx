import { KeyValue } from '@indus/ops-ui/card'
import { RenderedEmail } from '@indus/ops-ui/mail'
import { Chip } from '@indus/ops-ui/status'
import { Timeline } from '@indus/ops-ui/timeline'
import type { Route } from 'next'
import Link from 'next/link'
import type { RecipientDetail } from '../../data/chasing'
import ReviewCardClient from '../review/ReviewCardClient'

/**
 * Board 138 · Chasing, one supplier on one IH-RFQ (S14-T02; T2 drawn by its own frame like boards 135/136): the
 * timeline (sent, reply-by, each chaser with who sent it and at which level, the escalation), the last chaser as it
 * went in the same thread, the out-of-office notes, the rule (from the Autopilot rules, never a literal), and on the
 * right the open card drawn as Review draws it: the escalation with its options, else the next chaser.
 */
const card = 'rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-5 py-4'

function Paragraphs({ text }: { text: string }) {
  return (
    <div className="text-io-ink flex flex-col gap-2.5 text-[13.5px] leading-[1.55]">
      {text
        .split(/\n{2,}/)
        .filter((p) => p.trim())
        .map((p, i) => (
          <p key={i} className="m-0 whitespace-pre-line">
            {p}
          </p>
        ))}
    </div>
  )
}

export default function RecipientChasePage({ d }: { d: RecipientDetail }) {
  const base = `/enquiries/${d.enquiryRef}/rfqs`
  return (
    <div data-built="rfq-chasing" data-template="T2" className="flex min-h-0 flex-1 flex-col">
      <header className="border-io-line bg-io-card flex items-center justify-between gap-4 border-b px-7 py-3.5">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="text-io-ink-3 text-[11.5px]">
            <Link href={`${base}?view=chasing` as Route} className="hover:text-io-ink io-focus">
              {d.enquiryRef}
            </Link>{' '}
            /{' '}
            <Link href={`${base}/${d.rfqRef}` as Route} className="hover:text-io-ink io-focus">
              {d.rfqRef}
            </Link>
          </nav>
          <h1 className="text-io-ink m-0 text-[18px] font-medium">
            {d.supplier} · {d.statusWord}
          </h1>
        </div>
        <span className="border-io-line-2 text-io-ink-2 rounded-io-tag border px-2 py-0.5 text-[12px]">
          Chase suppliers · {d.levelLabel}
        </span>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_440px] items-start gap-5 overflow-auto px-7 py-5">
        <div className="flex min-w-0 flex-col gap-4">
          <section aria-labelledby="tl-title" className={card}>
            <h2 id="tl-title" className="io-eyebrow m-0">
              Timeline
            </h2>
            <Timeline
              aria-label="Chasing timeline"
              items={d.timeline.map((t) => ({
                key: t.key,
                mark: t.mark,
                date: t.date,
                dateTime: t.dateTime,
                title: t.title,
                ...(t.sub ? { sub: t.sub } : {}),
              }))}
            />
          </section>

          {d.lastChaser ? (
            <section aria-labelledby="chaser-title" className={card}>
              <h2 id="chaser-title" className="io-eyebrow m-0">
                Chaser {d.lastChaser.n} · in the same thread
              </h2>
              <RenderedEmail
                subject={d.lastChaser.subject}
                from={{ name: 'Purchase', address: d.lastChaser.from }}
                to={d.lastChaser.to}
                {...(d.lastChaser.cc ? { cc: d.lastChaser.cc } : {})}
                time={
                  d.lastChaser.state === 'sent'
                    ? 'Sent'
                    : d.lastChaser.state === 'draft'
                      ? 'Draft'
                      : 'Queued'
                }
                body={<Paragraphs text={d.lastChaser.bodyText} />}
              />
            </section>
          ) : null}

          {d.outOfOffice.length ? (
            <section aria-labelledby="ooo-title" className={card}>
              <header className="flex items-center justify-between">
                <h2 id="ooo-title" className="io-eyebrow m-0">
                  Out of office · {d.supplier}
                </h2>
                <Chip tone="warn" label="Auto-reply" />
              </header>
              <ul className="m-0 flex list-none flex-col p-0">
                {d.outOfOffice.map((o) => (
                  <li
                    key={o.key}
                    className="border-io-line flex items-start gap-3 border-t py-3 first:border-t-0"
                  >
                    <span
                      role="img"
                      aria-label={o.ok ? 'Proposed' : 'Away'}
                      className={`${o.ok ? 'bg-io-ok-tint text-io-ok' : 'bg-io-paper text-io-ink-3'} rounded-io-pill grid size-5 flex-none place-items-center text-[11px] font-semibold`}
                    >
                      {o.ok ? '✓' : '–'}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="text-io-ink block text-[13px]">{o.title}</span>
                      <span className="text-io-ink-3 block text-[12.5px]">{o.sub}</span>
                    </span>
                    <span className="text-io-accent flex-none text-[12.5px]">Auto-reply</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="rule-title" className={card}>
            <h2 id="rule-title" className="io-eyebrow m-0">
              Rule
            </h2>
            <KeyValue
              pairs={[
                { label: 'First chaser', value: d.rule.first },
                { label: 'Then', value: d.rule.every },
                { label: 'Escalate', value: d.rule.escalate },
              ]}
            />
            <Link
              href={'/assistant/autopilot?action=chase_suppliers' as Route}
              className="text-io-accent hover:text-io-accent-hover io-focus rounded-io-tag self-start text-[12.5px]"
            >
              Change in Autopilot ↗
            </Link>
          </section>
        </div>

        <aside aria-label="Next step" className="flex flex-col gap-4">
          {d.card ? (
            <ReviewCardClient
              card={d.card}
              editHref={`/review?card=${d.card.ref}`}
              closeEditHref={`${base}/${d.rfqRef}`}
              editing={false}
            />
          ) : (
            <section className={card} aria-label="Next chaser">
              <h2 className="io-eyebrow m-0">Next chaser</h2>
              <p className="text-io-ink-2 m-0 text-[13px]">
                {d.nextChaser ??
                  'Nothing planned: this supplier has answered or is not being chased.'}
              </p>
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}
