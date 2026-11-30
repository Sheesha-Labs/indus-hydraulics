import { Chip } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import type { SupplierQuestionsView } from '../../../data/supplier-questions'
import QuestionActions from './QuestionActions'
import RoutingToggles from './RoutingToggles'

/**
 * Board 64 · questions from suppliers (S14-T05): the Assistant's strip, then three columns — the questions (each
 * "{code} · {supplier} · line #n" with where it stands), the selected question's thread (asked verbatim, relayed with
 * names removed, the client's answer, shared back as the same text) with the footer, and the effect: the line, each
 * supplier's quote, reply-by moves, how it prints on the quotation, and the routing toggles.
 */
const eyebrow = 'io-eyebrow m-0'

export default function SupplierQuestions({
  v,
  canAnswer,
}: {
  v: SupplierQuestionsView
  canAnswer: boolean
}) {
  const base = `/enquiries/${v.enquiryRef}/questions`
  return (
    <section
      data-part="supplier-questions"
      aria-label="Questions from suppliers"
      className="flex flex-col"
    >
      {v.banner ? (
        <div className="bg-io-accent-faint border-io-line flex items-center gap-3 border-b px-7 py-2.5 text-[13px]">
          <span className="bg-io-navy rounded-io-tag px-2 py-0.5 text-[10.5px] font-semibold tracking-wide text-white uppercase">
            Assistant
          </span>
          <span className="text-io-ink">{v.banner}</span>
        </div>
      ) : null}
      <div className="grid min-h-0 grid-cols-[330px_minmax(0,1fr)_330px]">
        <nav aria-label="Supplier questions" className="border-io-line border-r">
          <ul className="m-0 list-none p-0">
            {v.rows.map((r) => {
              const on = r.id === v.selectedId
              return (
                <li key={r.id} className="border-io-line border-b">
                  <Link
                    href={`${base}?question=${r.id}` as Route}
                    aria-current={on ? 'page' : undefined}
                    className={`${on ? 'bg-io-accent-faint shadow-[inset_3px_0_0_var(--io-accent)]' : 'hover:bg-io-paper'} io-focus flex flex-col gap-1.5 px-4 py-3.5`}
                  >
                    <span className="text-io-ink-3 text-[12px]">
                      <span className="text-io-ink font-medium">{r.code}</span> · {r.supplier} ·
                      line
                      {r.lineNo ? ` #${r.lineNo}` : ''}
                    </span>
                    <span className="text-io-ink text-[13.5px]">{r.question}</span>
                    <span>
                      <Chip tone={r.chip.tone} label={r.chip.label} />
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="border-io-line flex min-w-0 flex-col border-r">
          <div className="flex flex-1 flex-col gap-4 px-6 py-5">
            {v.line ? (
              <header>
                <h2 className="text-io-ink m-0 text-[16px] font-medium">{v.line.title}</h2>
                <p className="text-io-ink-3 m-0 text-[12.5px]">{v.line.sub}</p>
              </header>
            ) : null}
            <ol className="m-0 flex list-none flex-col gap-4 p-0" aria-label="What happened">
              {v.events.map((e) => (
                <li
                  key={e.key}
                  className="grid grid-cols-[14px_64px_minmax(0,1fr)] items-start gap-x-3"
                >
                  <span aria-hidden className="bg-io-accent rounded-io-pill mt-1 size-3" />
                  <span className="text-io-ink-3 text-[12px] tabular-nums">{e.date}</span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="text-io-ink text-[13px] font-medium">{e.title}</span>
                    {e.sub ? <span className="text-io-ink-3 text-[12px]">{e.sub}</span> : null}
                    {e.quote ? (
                      <blockquote
                        className={`${e.key === 'answered' ? 'border-io-accent bg-io-accent-faint border' : 'bg-io-paper'} rounded-io-ctl text-io-ink m-0 mt-2 px-4 py-3 text-[13.5px] leading-[1.5]`}
                      >
                        “{e.quote}”
                      </blockquote>
                    ) : null}
                    {e.email ? (
                      <div className="rounded-io-card border-io-line bg-io-card mt-2 border">
                        <div className="border-io-line grid grid-cols-[64px_minmax(0,1fr)] border-b px-4 py-2 text-[12.5px]">
                          <span className="text-io-ink-3">To</span>
                          <span className="text-io-ink">{e.email.to}</span>
                        </div>
                        <p className="text-io-ink m-0 px-4 py-3 text-[13px] leading-[1.55] whitespace-pre-line">
                          {e.email.body}
                        </p>
                      </div>
                    ) : null}
                  </span>
                </li>
              ))}
            </ol>
            {v.rows.length === 0 ? (
              <p className="text-io-ink-3 m-0 text-[13px]">
                No supplier has asked anything yet. A question in a supplier’s reply appears here,
                pauses their reply-by and goes to the client without names.
              </p>
            ) : null}
          </div>
          <div className="border-io-line border-t px-6 py-3.5">
            <QuestionActions
              enquiryId={v.enquiryId}
              enquiryRef={v.enquiryRef}
              questionId={v.selectedId}
              canAnswer={canAnswer}
              canRelay={v.rows.some((r) => r.chip.label === 'New')}
            />
          </div>
        </div>

        <aside aria-label="Effect" className="flex flex-col gap-4 px-5 py-5">
          {v.effect ? (
            <>
              <section aria-label="Effect on the line" className="flex flex-col gap-2">
                <h2 className={eyebrow}>Effect on the line</h2>
                <dl className="rounded-io-card border-io-line m-0 flex flex-col gap-2 border px-3.5 py-3 text-[12.5px]">
                  {v.effect.spec ? (
                    <div className="flex justify-between gap-3">
                      <dt className="text-io-ink-2">Line spec</dt>
                      <dd className="text-io-ink m-0 text-right">{v.effect.spec}</dd>
                    </div>
                  ) : null}
                  {v.effect.quotes.map((q) => (
                    <div key={q.supplier} className="flex items-center justify-between gap-3">
                      <dt className="text-io-ink-2 truncate">{q.supplier} quote</dt>
                      <dd className="m-0">
                        <Chip tone={q.tone} label={q.state} />
                      </dd>
                    </div>
                  ))}
                </dl>
                {v.effect.staleNote ? (
                  <p className="text-io-ink-3 m-0 text-[12.5px]">{v.effect.staleNote}</p>
                ) : null}
              </section>
              {v.effect.replyBys.length ? (
                <section aria-label="Reply-by dates" className="flex flex-col gap-2">
                  <h2 className={eyebrow}>Reply-by dates</h2>
                  <dl className="rounded-io-card border-io-line m-0 flex flex-col gap-1.5 border px-3.5 py-3 text-[12.5px]">
                    {v.effect.replyBys.map((r) => (
                      <div key={r.label} className="flex justify-between gap-3">
                        <dt className="text-io-ink-2 truncate">{r.label}</dt>
                        <dd className="text-io-ink m-0 tabular-nums">{r.value}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-io-ink-3 m-0 text-[12.5px]">
                    A question pauses the supplier’s reply-by date until the answer is sent, so it
                    is not counted late.
                  </p>
                </section>
              ) : null}
              {v.effect.print ? (
                <section aria-label="On the client quotation" className="flex flex-col gap-2">
                  <h2 className={eyebrow}>On the client quotation</h2>
                  <div className="bg-io-paper rounded-io-ctl text-io-ink px-3.5 py-3 text-[12.5px]">
                    <p className="m-0">{v.effect.print.line}</p>
                    <p className="m-0">{v.effect.print.answer}</p>
                  </div>
                </section>
              ) : null}
            </>
          ) : null}
          <section aria-label="Routing" className="flex flex-col gap-2">
            <h2 className={eyebrow}>Routing</h2>
            <RoutingToggles enquiryId={v.enquiryId} enquiryRef={v.enquiryRef} routing={v.routing} />
          </section>
        </aside>
      </div>
    </section>
  )
}
