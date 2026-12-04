'use client'

import { Button, ButtonLink } from '@indus/ops-ui/controls'
import { Banner, Chip } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode } from 'react'
import {
  confirmQuoteAction,
  rejectQuoteAction,
  remapLineAction,
} from '../../app/(console)/enquiries/[ref]/compare/actions/quotes'
import type { CapturedQuoteView as View } from '../../data/quotes'
import QuoteSourcePane from './QuoteSourcePane'
import { TipAnchor } from '@indus/ops-ui/overlay'

/**
 * Board 142 · Captured quote (S15-T04). The supplier's original on the left with every captured value marked where it
 * was read; the structured quote on the right: header terms, mapped lines with confidence, flags and the status.
 * Click any value to see where it was read. People confirm or fix the mapping; they never retype a printed value
 * (there is no input for a price, quantity or term here).
 */
const CONF: Record<'sure' | 'likely' | 'unsure', { tone: 'ok' | 'warn' | 'bad'; label: string }> = {
  sure: { tone: 'ok', label: 'Sure' },
  likely: { tone: 'warn', label: 'Likely' },
  unsure: { tone: 'bad', label: 'Unsure' },
}

function Value({
  spanId,
  active,
  onPick,
  children,
}: {
  spanId: string | null | undefined
  active: string | null
  onPick: (id: string) => void
  children: ReactNode
}) {
  if (!spanId) return <>{children}</>
  return (
    <button
      type="button"
      onClick={() => onPick(spanId)}
      aria-pressed={active === spanId}
      className={`io-focus rounded-io-tag -mx-0.5 px-0.5 text-left ${active === spanId ? 'bg-io-accent-tint text-io-ink' : 'hover:bg-io-fill'}`}
    >
      {children}
    </button>
  )
}

export default function CapturedQuoteView({ view, isOwner }: { view: View; isOwner: boolean }) {
  const router = useRouter()
  const firstPrice = view.lines.find((l) => l.fields.unitPrice)?.fields.unitPrice ?? null
  const [active, setActiveRaw] = useState<string | null>(firstPrice)
  const [follow, setFollow] = useState(false)
  const setActive = (id: string | null) => {
    setFollow(true)
    setActiveRaw(id)
  }
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const live = !['superseded', 'rejected', 'duplicate'].includes(view.status)
  const blocked =
    view.openExceptions > 0
      ? `${view.openExceptions} exception${view.openExceptions === 1 ? '' : 's'} open: resolve them in Review first`
      : !isOwner && view.flags.some((f) => f.tone === 'warn')
        ? 'A quote with flags is confirmed by the Owner'
        : null

  const run = (p: Promise<{ success: boolean; error?: string }>) =>
    start(async () => {
      const r = await p
      if (r.success) {
        setError(null)
        router.refresh()
      } else setError(r.error ?? 'Not done')
    })

  return (
    <div data-built="captured-quote" className="flex min-h-0 flex-1 flex-col">
      <header className="border-io-line bg-io-card flex items-center justify-between gap-4 border-b px-7 py-3.5">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="text-io-ink-3 text-[11.5px]">
            <Link
              href={`/enquiries/${view.enquiryRef}/compare` as Route}
              className="hover:text-io-ink io-focus"
            >
              {view.enquiryRef} / Compare
            </Link>{' '}
            / {view.supplier}
          </nav>
          <h1 className="text-io-ink m-0 text-[18px] font-medium">{view.title}</h1>
        </div>
        <div className="flex flex-none items-center gap-2.5">
          <Chip
            tone={
              view.status === 'confirmed' ? 'ok' : view.status === 'needs_review' ? 'warn' : 'acc'
            }
            label={view.statusChip}
          />
          {view.threadId ? (
            <ButtonLink href={`/mail/all/${view.threadId}`} variant="secondary">
              Open in Mail
            </ButtonLink>
          ) : null}
          {live && view.status !== 'confirmed' ? (
            <Button
              variant="primary"
              disabled={!!blocked || pending}
              {...(blocked ? { title: blocked } : {})}
              onClick={() =>
                run(confirmQuoteAction({ quoteId: view.id, enquiryRef: view.enquiryRef }))
              }
            >
              Confirm
            </Button>
          ) : null}
        </div>
      </header>
      {error ? (
        <Banner tone="bad" className="mx-7 mt-3 px-3 py-2.5 text-[12.5px]">
          {error}
        </Banner>
      ) : null}
      {blocked && live && view.status !== 'confirmed' ? (
        <p className="text-io-ink-3 mx-7 mt-2 mb-0 text-[12px]">{blocked}.</p>
      ) : null}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-5 overflow-auto px-7 py-5">
        <section aria-label="Source" className="flex min-w-0 flex-col gap-2.5">
          <div className="text-io-ink-3 flex items-center justify-between gap-3 text-[11.5px]">
            <span className="tracking-[0.06em] uppercase">{view.sourceLabel}</span>
            <span>{view.received}</span>
          </div>
          <div className="border-io-line bg-io-card rounded-io-card border px-5 py-5">
            <QuoteSourcePane
              source={view.source}
              spans={view.spans}
              active={active}
              follow={follow}
            />
          </div>
          {view.sources.length ? (
            <div aria-label="Sources" className="flex flex-wrap items-center gap-1.5 text-[12px]">
              <span className="text-io-ink-3">
                {view.sources.every((x) => x.startsWith('quote'))
                  ? 'Forwarded twice: one quote, sources'
                  : 'One quote from several emails'}
              </span>
              {view.sources.map((x) => (
                <Chip key={x} tone="n" label={x} />
              ))}
            </div>
          ) : null}
          <p className="text-io-ink-3 m-0 text-[12px] leading-[1.5]">
            Every captured value is in the source as printed. Click a value on the right to see
            where it was read.
          </p>
        </section>
        <div className="flex min-w-0 flex-col gap-4">
          <section
            aria-label="Quote"
            className="border-io-line bg-io-card rounded-io-card flex flex-col gap-2.5 border px-4.5 py-4"
          >
            <h2 className="text-io-ink-3 m-0 text-[10.5px] font-medium tracking-[0.08em] uppercase">
              Quote
            </h2>
            <dl className="border-io-line rounded-io-ctl m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 border px-3.5 py-3 text-[12.5px]">
              {view.terms.map((t) => (
                <div key={t.key} className="contents">
                  <dt className="text-io-ink-2">{t.label}</dt>
                  <dd className="text-io-ink m-0 text-right">
                    <Value spanId={t.spanId} active={active} onPick={setActive}>
                      {t.value}
                    </Value>
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section
            aria-label="Captured lines"
            className="border-io-line bg-io-card rounded-io-card overflow-hidden border"
          >
            <table className="w-full border-collapse text-[12.5px]">
              <thead>
                <tr className="text-io-ink-3 border-io-line border-b text-left text-[10.5px] tracking-[0.08em] uppercase">
                  <th scope="col" className="px-3.5 py-2.5 font-medium">
                    #
                  </th>
                  <th scope="col" className="py-2.5 font-medium">
                    Line
                  </th>
                  <th scope="col" className="py-2.5 font-medium">
                    Qty
                  </th>
                  <th scope="col" className="py-2.5 font-medium">
                    Unit
                  </th>
                  <th scope="col" className="py-2.5 font-medium">
                    Lead
                  </th>
                  <th scope="col" className="py-2.5 pr-3.5 font-medium">
                    Notes
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.lines.map((l) => (
                  <tr
                    key={l.id}
                    data-tone={l.flagged ? 'flag' : undefined}
                    className={`border-io-line border-b last:border-b-0 ${l.flagged ? 'bg-io-warn-tint' : ''}`}
                  >
                    <td className="text-io-ink-3 px-3.5 py-2.5 tabular-nums">{l.no}</td>
                    <td className="text-io-ink py-2.5">
                      <Value
                        spanId={l.fields.partNo ?? l.fields.description}
                        active={active}
                        onPick={setActive}
                      >
                        {l.line}
                      </Value>
                    </td>
                    <td className="text-io-ink py-2.5 tabular-nums">
                      <Value spanId={l.fields.qty} active={active} onPick={setActive}>
                        {l.qty}
                      </Value>
                    </td>
                    <td className="text-io-ink py-2.5 tabular-nums">
                      <Value spanId={l.fields.unitPrice} active={active} onPick={setActive}>
                        {l.unit}
                      </Value>
                    </td>
                    <td className="text-io-ink-2 py-2.5">
                      <Value spanId={l.fields.leadTime} active={active} onPick={setActive}>
                        {l.lead}
                      </Value>
                    </td>
                    <td className="py-2.5 pr-3.5">
                      <span className="flex items-center gap-1.5">
                        {l.confidence !== 'sure' ? (
                          <TipAnchor tipKey="confidence_chip">
                            <Chip tone={CONF[l.confidence].tone} label={CONF[l.confidence].label} />
                          </TipAnchor>
                        ) : null}
                        <span className="text-io-ink-3 text-[11.5px]">{l.notes}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section
            aria-label="Flags"
            className="border-io-line bg-io-card rounded-io-card flex flex-col border px-4.5 py-4"
          >
            <h2 className="text-io-ink-3 m-0 mb-1 text-[10.5px] font-medium tracking-[0.08em] uppercase">
              Flags
            </h2>
            <ul className="m-0 flex list-none flex-col p-0">
              {view.flags.map((f, i) => (
                <li
                  key={i}
                  className="border-io-line flex items-start justify-between gap-3 border-b py-3 last:border-b-0"
                >
                  <span className="flex items-start gap-2.5">
                    <span
                      aria-hidden
                      className={`rounded-io-pill mt-0.5 inline-flex size-4 flex-none items-center justify-center text-[10px] ${f.tone === 'ok' ? 'bg-io-ok-tint text-io-ok' : f.tone === 'bad' ? 'bg-io-bad-tint text-io-bad' : 'bg-io-warn-tint text-io-warn'}`}
                    >
                      {f.tone === 'ok' ? '✓' : '!'}
                    </span>
                    <span className="flex flex-col">
                      <span className="text-io-ink text-[13px]">{f.title}</span>
                      <span className="text-io-ink-3 text-[12px]">{f.sub}</span>
                    </span>
                  </span>
                  {f.spanId ? (
                    <button
                      type="button"
                      onClick={() => setActive(f.spanId)}
                      className="text-io-accent hover:text-io-accent-hover io-focus text-[12px]"
                    >
                      Source
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>

          <section
            aria-label="Status"
            className="border-io-line bg-io-card rounded-io-card flex flex-col gap-2.5 border px-4.5 py-4"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-io-ink-3 m-0 text-[10.5px] font-medium tracking-[0.08em] uppercase">
                Status
              </h2>
              <span className="text-io-ink-3 text-[12px]">
                Capture supplier quotes ·{' '}
                {view.autoConfirmed ? 'Do it, tell you' : 'Draft, ask you'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <Chip tone="acc" label={`Captured · Assistant ${view.capturedAt}`} />
              <span aria-hidden className="text-io-ink-3">
                →
              </span>
              <Chip
                tone={view.confirmedBy ? 'ok' : 'n'}
                label={
                  view.confirmedBy
                    ? `Confirmed by ${view.confirmedBy}${view.confirmedAt ? ` ${view.confirmedAt}` : ''}`
                    : 'Confirmed by a person'
                }
              />
            </div>
          </section>

          {live && view.status !== 'confirmed' ? (
            <details className="text-io-ink-2 text-[12.5px]">
              <summary className="io-focus cursor-pointer">
                Fix a mapping, or this is not a quote
              </summary>
              <FixMapping view={view} onRun={run} pending={pending} />
            </details>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function FixMapping({
  view,
  onRun,
  pending,
}: {
  view: View
  onRun: (p: Promise<{ success: boolean; error?: string }>) => void
  pending: boolean
}) {
  const [line, setLine] = useState(view.lines[0]?.id ?? '')
  const [target, setTarget] = useState(
    view.lines[0]?.enquiryLineId ?? view.enquiryLines[0]?.id ?? ''
  )
  const [alt, setAlt] = useState(false)
  const [reason, setReason] = useState('')
  return (
    <div className="mt-2.5 flex flex-col gap-2.5">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-io-ink-3 text-[11.5px]">Captured line</span>
          <select
            value={line}
            onChange={(e) => setLine(e.target.value)}
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2"
          >
            {view.lines.map((l, i) => (
              <option key={l.id} value={l.id}>{`${i + 1} · ${l.line}`}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-io-ink-3 text-[11.5px]">Maps to</span>
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2"
          >
            {view.enquiryLines.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
            <option value="">Not quoted</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 pb-1.5">
          <input type="checkbox" checked={alt} onChange={(e) => setAlt(e.target.checked)} />
          <span>Alternative</span>
        </label>
        <Button
          size="sm"
          disabled={pending || !line}
          onClick={() =>
            onRun(
              remapLineAction(
                target
                  ? {
                      kind: 'line',
                      quoteLineId: line,
                      enquiryLineId: target,
                      alternative: alt,
                      enquiryRef: view.enquiryRef,
                    }
                  : { kind: 'not_quoted', quoteLineId: line, enquiryRef: view.enquiryRef }
              )
            )
          }
        >
          Apply mapping
        </Button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[260px] flex-1 flex-col gap-1">
          <span className="text-io-ink-3 text-[11.5px]">Not a quote, or the wrong RFQ: why?</span>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="border-io-stroke rounded-io-ctl bg-io-card io-focus-field h-8 border px-2"
          />
        </label>
        <Button
          size="sm"
          variant="danger"
          disabled={pending || reason.trim().length < 3}
          onClick={() =>
            onRun(rejectQuoteAction({ quoteId: view.id, reason, enquiryRef: view.enquiryRef }))
          }
        >
          Reject
        </Button>
      </div>
    </div>
  )
}
