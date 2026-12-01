'use client'

import { Button } from '@indus/ops-ui/controls'
import { Chip } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { setPromisedDateAction } from '../../app/(console)/enquiries/[ref]/compare/actions/quotes'
import type { QuoteStatesView, StateCard, StateLine } from '../../data/quote-states'

/**
 * Board 144 · Partial, regret, alternative and conditional (S15-T06): the four line kinds on this enquiry's
 * captured quotes and what each does. A partial keeps the RFQ open and the chasers count from the promised date
 * (set here when the supplier gave none); a regret is a reply; an alternative is a deviation for the client; a
 * condition becomes a chip on Compare.
 */
const MARK: Record<StateLine['mark'], { cls: string; glyph: string }> = {
  ok: { cls: 'bg-io-ok-tint text-io-ok', glyph: '✓' },
  todo: { cls: 'bg-io-fill text-io-ink-3', glyph: '–' },
  n: { cls: 'bg-io-fill text-io-ink-3', glyph: '–' },
  warn: { cls: 'bg-io-warn-tint text-io-warn', glyph: '!' },
}

function PromisedDate({ card, enquiryRef }: { card: StateCard; enquiryRef: string }) {
  const router = useRouter()
  const [date, setDate] = useState(card.promise?.date ?? '')
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<string | null>(null)
  if (!card.promise) return null
  return (
    <div className="flex items-end gap-2 pt-1">
      <label className="flex flex-col gap-1 text-[11.5px]">
        <span className="text-io-ink-3">Promised by</span>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[12.5px]"
        />
      </label>
      <Button
        size="sm"
        disabled={pending || !date || date === card.promise.date}
        onClick={() =>
          start(async () => {
            const r = await setPromisedDateAction({
              recipientId: card.promise!.recipientId,
              date,
              enquiryRef,
            })
            setMsg(r.success ? 'Saved' : r.error)
            if (r.success) router.refresh()
          })
        }
      >
        Set date
      </Button>
      {msg ? <span className="text-io-ink-3 pb-1.5 text-[12px]">{msg}</span> : null}
    </div>
  )
}

export default function QuoteStatesPanel({ view }: { view: QuoteStatesView }) {
  return (
    <div data-built="quote-states" className="flex min-h-0 flex-1 flex-col">
      <header className="border-io-line bg-io-card border-b px-7 py-3.5">
        <nav aria-label="Breadcrumb" className="text-io-ink-3 text-[11.5px]">
          <Link
            href={`/enquiries/${view.enquiryRef}/compare` as Route}
            className="hover:text-io-ink io-focus"
          >
            {view.enquiryRef} / Compare
          </Link>
        </nav>
        <h1 className="text-io-ink m-0 text-[18px] font-medium">Quote states</h1>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-2 items-start gap-4 overflow-auto px-7 py-5">
        {view.cards.map((c) => (
          <section
            key={c.key}
            aria-label={`${c.title} · ${c.meta}`}
            data-state-card={c.kind}
            className="border-io-line bg-io-card rounded-io-card flex flex-col border px-4.5 py-4"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-io-ink m-0 text-[14px] font-medium">{c.title}</h2>
              <Chip tone={c.chip.tone} label={c.chip.label} />
            </div>
            <p className="text-io-ink-3 mt-2 mb-0 text-[12.5px]">{c.meta}</p>
            {c.kind === 'regret' && c.note ? (
              <p className="bg-io-paper border-io-line rounded-io-ctl text-io-ink mt-3 mb-0 border px-3.5 py-3 text-[13px]">
                {c.note.text}
              </p>
            ) : null}
            <ul className="m-0 mt-2 flex list-none flex-col p-0">
              {c.lines.map((l, i) => (
                <li
                  key={i}
                  className="border-io-line flex items-start justify-between gap-3 border-t py-3"
                >
                  <span className="flex items-start gap-2.5">
                    <span
                      aria-hidden
                      className={`rounded-io-pill mt-0.5 inline-flex size-4 flex-none items-center justify-center text-[10px] ${MARK[l.mark].cls}`}
                    >
                      {MARK[l.mark].glyph}
                    </span>
                    <span className="flex flex-col">
                      <span className="text-io-ink text-[13px]">{l.title}</span>
                      {l.sub ? <span className="text-io-ink-3 text-[12px]">{l.sub}</span> : null}
                    </span>
                  </span>
                  {l.href ? (
                    <Link
                      href={l.href as Route}
                      className="text-io-accent hover:text-io-accent-hover io-focus text-[12px]"
                    >
                      {l.hrefLabel}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
            {c.kind === 'alternative' && c.note ? (
              <div className="bg-io-paper border-io-line rounded-io-ctl flex flex-col gap-1.5 border px-3.5 py-3">
                <span className="text-io-ink-3 text-[10.5px] tracking-[0.08em] uppercase">
                  {c.note.label}
                </span>
                <span className="text-io-ink text-[13px] leading-[1.45]">{c.note.text}</span>
              </div>
            ) : null}
            {c.kind === 'partial' ? <PromisedDate card={c} enquiryRef={view.enquiryRef} /> : null}
          </section>
        ))}
        {!view.cards.length ? (
          <p className="text-io-ink-3 m-0 text-[13px]">
            Every captured line is a full quote: nothing partial, regretted, alternative or
            conditional.
          </p>
        ) : null}
      </div>
    </div>
  )
}
