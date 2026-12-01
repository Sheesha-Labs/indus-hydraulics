'use client'

import { OptionGroup } from '@indus/ops-ui/assistant'
import { Button } from '@indus/ops-ui/controls'
import { Banner, Chip, Tag } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { resolveQuoteExceptionAction } from '../../../app/(console)/review/actions/resolve-quote-exception'
import type { ExceptionCard, ExceptionsView } from '../../../data/quote-exceptions'

/**
 * Board 143 · Quote mapping exceptions (S15-T05): one compact card per exception across the enquiry's supplier
 * quotes, with what the supplier wrote, the figures code computed and two or three options with their effects.
 * Apply decides that one exception; the quote is confirmed when its last one goes. Values are mapped, converted or
 * questioned, never retyped; the Owner names a currency only with a reason.
 */
function Card({
  c,
  enquiryRef,
  isOwner,
}: {
  c: ExceptionCard
  enquiryRef: string
  isOwner: boolean
}) {
  const router = useRouter()
  const first = c.options.find((o) => o.suggested)?.id ?? c.options[0]?.id ?? ''
  const [choice, setChoice] = useState(first)
  const [later, setLater] = useState(false)
  const [reason, setReason] = useState('')
  const [currency, setCurrency] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const opt = c.options.find((o) => o.id === choice)
  const ownerOnly = !!opt?.ownerOnly && !isOwner
  if (later)
    return (
      <article
        aria-label={`${c.title} · later`}
        className="border-io-line bg-io-card rounded-io-card text-io-ink-3 border px-4.5 py-3 text-[12.5px]"
      >
        {c.title} · {c.supplier} · back on your next visit.{' '}
        <button type="button" className="text-io-accent io-focus" onClick={() => setLater(false)}>
          Show
        </button>
      </article>
    )
  return (
    <article
      aria-label={`${c.title} · ${c.supplier}`}
      data-exception={c.kind}
      className="border-io-line bg-io-card rounded-io-card flex flex-col overflow-hidden border"
    >
      <div className="flex flex-col gap-3.5 px-4.5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <Chip tone="acc" label={c.title} />
            <Link
              href={`/enquiries/${enquiryRef}/compare/quotes/${c.quoteId}` as Route}
              className="text-io-ink-3 hover:text-io-ink io-focus truncate text-[12.5px]"
            >
              {c.supplier} · {c.quoteRef}
            </Link>
          </span>
          <Tag kind="assistant">Assistant</Tag>
        </div>
        <div className="bg-io-paper border-io-line rounded-io-ctl flex flex-col gap-1.5 border px-3.5 py-3">
          <span className="text-io-ink-3 text-[10.5px] tracking-[0.08em] uppercase">
            Supplier wrote
          </span>
          <span className="text-io-ink text-[13px] leading-[1.45]">{c.wrote}</span>
        </div>
        {c.figures.length ? (
          <dl className="border-io-line rounded-io-ctl m-0 grid grid-cols-[minmax(0,1fr)_auto] gap-y-1 border px-3.5 py-2.5 text-[12px]">
            {c.figures.map((f) => (
              <div key={f.label} className="contents">
                <dt className="text-io-ink-2">{f.label}</dt>
                <dd className="text-io-ink m-0 text-right tabular-nums">{f.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {c.note ? <p className="text-io-ink-3 m-0 text-[12.5px] leading-[1.5]">{c.note}</p> : null}
        <OptionGroup
          name={`exception-${c.id}`}
          items={c.options.map((o) => ({
            value: o.id,
            title: o.label,
            sub: o.effect,
            ...(o.confidence ? { tag: o.confidence } : {}),
            ...(o.suggested ? { suggested: true } : {}),
          }))}
          value={choice}
          onValueChange={setChoice}
        />
        {opt?.needsReason ? (
          <div className="flex gap-2">
            <label className="flex w-24 flex-col gap-1 text-[11.5px]">
              <span className="text-io-ink-3">Currency</span>
              <input
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[13px]"
              />
            </label>
            <label className="flex flex-1 flex-col gap-1 text-[11.5px]">
              <span className="text-io-ink-3">Why (recorded as Decided by you)</span>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2 text-[13px]"
              />
            </label>
          </div>
        ) : null}
        {ownerOnly ? (
          <p className="text-io-ink-3 m-0 text-[12px]">
            This option changes a price, a quantity or a currency: the Owner applies it.
          </p>
        ) : null}
        {error ? (
          <Banner tone="bad" className="px-3 py-2 text-[12.5px]">
            {error}
          </Banner>
        ) : null}
      </div>
      <div className="border-io-line flex items-center gap-3 border-t px-4.5 py-3.5">
        <Button
          variant="primary"
          disabled={pending || !choice || ownerOnly}
          onClick={() =>
            start(async () => {
              const r = await resolveQuoteExceptionAction({
                exceptionId: c.id,
                optionId: choice,
                enquiryRef,
                ...(reason ? { reason } : {}),
                ...(currency ? { currency } : {}),
              })
              if (r.success) {
                setError(null)
                router.refresh()
              } else setError(r.error)
            })
          }
        >
          Apply
        </Button>
        <Button variant="ghost" onClick={() => setLater(true)}>
          Later
        </Button>
      </div>
    </article>
  )
}

export default function QuoteExceptionsPanel({
  view,
  isOwner,
}: {
  view: ExceptionsView
  isOwner: boolean
}) {
  const n = view.cards.length
  return (
    <div data-built="quote-exceptions" className="flex min-h-0 flex-1 flex-col">
      <header className="border-io-line bg-io-card flex items-center justify-between gap-4 border-b px-7 py-3.5">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="text-io-ink-3 text-[11.5px]">
            <Link href={'/review' as Route} className="hover:text-io-ink io-focus">
              Review
            </Link>{' '}
            /{' '}
            <Link
              href={`/enquiries/${view.enquiryRef}/compare` as Route}
              className="hover:text-io-ink io-focus"
            >
              {view.enquiryRef}
            </Link>
          </nav>
          <h1 className="text-io-ink m-0 text-[18px] font-medium">
            Quote mapping · {n} exception{n === 1 ? '' : 's'}
          </h1>
        </div>
        <span className="border-io-stroke text-io-ink-2 rounded-io-tag border px-2 py-0.5 text-[11.5px]">
          Asks you
        </span>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-3 items-start gap-4 overflow-auto px-7 py-5">
        {view.cards.map((c) => (
          <Card key={c.id} c={c} enquiryRef={view.enquiryRef} isOwner={isOwner} />
        ))}
        {!n ? (
          <p className="text-io-ink-3 col-span-2 m-0 text-[13px]">
            Nothing to decide: every captured value is mapped.
          </p>
        ) : null}
        <aside
          aria-label="Rule"
          className="border-io-line bg-io-card rounded-io-card flex flex-col gap-2 border px-4.5 py-4"
        >
          <h2 className="text-io-ink-3 m-0 text-[10.5px] font-medium tracking-[0.08em] uppercase">
            Rule
          </h2>
          <p className="text-io-ink-2 m-0 text-[12.5px] leading-[1.55]">
            Captured values can be mapped, converted or questioned, never retyped. A conversion
            shows both the printed value and the result, e.g. “EUR 1.385,00 per set → 692.50 per
            piece”.
          </p>
        </aside>
      </div>
    </div>
  )
}
