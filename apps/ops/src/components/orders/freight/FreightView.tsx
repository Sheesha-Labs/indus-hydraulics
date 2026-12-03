import { FREIGHT_COMPONENTS, FREIGHT_COMPONENT_LETTER, rateTrim } from '@indus/ops-core'
import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import type { ForwarderOption } from '../../../server/directory/forwarders'
import { MODE_WORD, type FreightView as View } from '../../../server/orders/freight'
import { BookButton, CaptureForm, RequestForm, SelectButton } from './FreightControls'

/**
 * Board 43 · Freight quotes (S25-T04, T6): the shipment card (pickups, cargo, delivery, budget), the comparison grid
 * (one row per forwarder: mode and route, transit, arrival against the client's date, USD at the locked rate with the
 * difference to budget, P E I C D, validity), the selected quote's summary, and the requests out.
 */
const day = (d: string | null) =>
  d
    ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })
    : '—'
const usd = (v: string | null) =>
  v === null
    ? '—'
    : `USD ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
const n = (v: number | null, unit: string) =>
  v === null ? `${unit} ?` : `${v.toLocaleString('en-US')} ${unit}`
const REQUEST_WORD: Record<string, string> = {
  draft: 'Drafted',
  sent: 'Asked',
  quoted: 'Quoted',
  declined: 'Declined',
  no_reply: 'No reply',
  cancelled: 'Cancelled',
}

export default function FreightView({
  v,
  forwarders,
  isOwner,
}: {
  v: View
  forwarders: ForwarderOption[]
  isOwner: boolean
}) {
  const chosen =
    v.quotes.find((q) => q.status === 'selected') ??
    v.quotes.find((q) => q.id === v.recommended.id) ??
    null
  const allLate =
    v.quotes.length > 0 && v.quotes.every((q) => q.spareDays !== null && q.spareDays < 0)
  return (
    <div data-built="order-freight" className="flex flex-col gap-4 px-6 py-5">
      <nav aria-label="Freight views" className="flex gap-3 text-[12.5px]">
        <span className="font-medium">Freight quotes</span>
        <a
          href={`/orders/${v.ref}/freight?view=split`}
          className="io-focus rounded-io-tag text-io-ink-2 underline"
        >
          Split shipment
        </a>
      </nav>
      {v.pausedReason ? (
        <output className="bg-io-warn-tint border-io-line rounded-io-card block border px-4 py-2.5 text-[12.5px]">
          Freight booking is paused: {v.pausedReason}. It resumes when the inspection is released.
        </output>
      ) : null}
      <div className="grid grid-cols-[minmax(0,1fr)_340px] gap-6">
        <Card
          eyebrow="Shipment"
          pairs={[
            ...v.cargo.pickups.map((p) => ({
              label: `Pick-up ${p.label}`,
              value:
                [p.origin.city, p.origin.country].filter(Boolean).join(', ') ||
                'Address to confirm',
              sub: p.readyDate ? `ready ${day(p.readyDate)}` : 'ready date to confirm',
            })),
            {
              label: 'Cargo',
              value: `${n(v.cargo.totals.cases, 'cases')} · ${n(v.cargo.totals.grossKg, 'kg')} · ${n(v.cargo.totals.volumeM3, 'm³')}`,
              ...(v.cargo.missing.length
                ? { sub: `${v.cargo.missing.length} figures to confirm`, emphasis: 'bad' as const }
                : {}),
            },
            {
              label: 'Deliver',
              value: `${v.incoterm ?? 'Terms to confirm'} ${v.deliveryPoint ?? ''}`.trim(),
              sub: v.clientDate ? `by ${day(v.clientDate)}` : 'no client date',
            },
            {
              label: 'Budget',
              value: v.budget.usd ? usd(v.budget.usd) : '—',
              ...(v.budget.pct
                ? {
                    sub: `${v.budget.pct}% of supplier cost${v.budget.basis === 'fallback_4pct' ? ' (no estimate)' : ''}`,
                  }
                : {}),
            },
          ]}
        />
        <Card
          eyebrow={`Request quotes from ${forwarders.length} forwarder${forwarders.length === 1 ? '' : 's'}`}
        >
          {forwarders.length ? (
            <RequestForm orderRef={v.ref} forwarders={forwarders} missing={v.cargo.missing} />
          ) : (
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              Mark a company as a forwarder in Suppliers first.
            </p>
          )}
        </Card>
      </div>
      <section aria-label="Freight quotes" className="flex flex-col gap-2">
        <table className="bg-io-card border-io-line rounded-io-card w-full border-separate border-spacing-0 border text-[12.5px]">
          <thead>
            <tr className="text-io-ink-3 text-left text-[11px] tracking-wide uppercase">
              {[
                'Forwarder',
                'Mode & route',
                'Transit',
                'Arrives',
                `Against ${day(v.clientDate)}`,
                'Cost USD',
                'Includes',
                'Valid',
              ].map((h) => (
                <th key={h} className="border-io-line border-b px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
              <th aria-label="Choose" className="border-io-line border-b px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {v.quotes.map((q) => (
              <tr
                key={q.id}
                aria-selected={q.status === 'selected'}
                className={q.status === 'selected' ? 'bg-io-accent-tint' : undefined}
              >
                <td className="border-io-line border-b px-3 py-2">
                  <span className="font-medium">{q.forwarder}</span>
                  {q.id === v.recommended.id ? (
                    <Chip tone="ok" label="Recommended" className="ml-2" />
                  ) : null}
                  {q.forwarderRef ? (
                    <span className="text-io-ink-3 block text-[11.5px]">{q.forwarderRef}</span>
                  ) : null}
                </td>
                <td className="border-io-line border-b px-3 py-2">
                  {MODE_WORD[q.mode as keyof typeof MODE_WORD] ?? q.mode}
                  {q.route ? (
                    <span className="text-io-ink-3 block text-[11.5px]">{q.route}</span>
                  ) : null}
                </td>
                <td className="border-io-line border-b px-3 py-2 tabular-nums">
                  {q.transitDays !== null ? `${q.transitDays} d` : '—'}
                </td>
                <td className="border-io-line border-b px-3 py-2 tabular-nums">{day(q.arrives)}</td>
                <td className="border-io-line border-b px-3 py-2">
                  {q.spareDays === null ? (
                    '—'
                  ) : q.spareDays < 0 ? (
                    <Chip tone="bad" label={`late ${-q.spareDays} d`} />
                  ) : (
                    `${q.spareDays} days spare`
                  )}
                </td>
                <td className="border-io-line border-b px-3 py-2 tabular-nums">
                  {usd(q.comparableUsd)}
                  {q.vsBudgetUsd ? (
                    <span
                      className={`block text-[11.5px] ${Number(q.vsBudgetUsd) > 0 ? 'text-io-bad' : 'text-io-ink-3'}`}
                    >
                      vs budget {Number(q.vsBudgetUsd) > 0 ? '+' : '−'}
                      {Math.abs(Number(q.vsBudgetUsd)).toLocaleString('en-US', {
                        maximumFractionDigits: 0,
                      })}
                    </span>
                  ) : null}
                  {q.fx && q.currency !== 'USD' ? (
                    <span className="text-io-ink-3 block text-[11px]">
                      {q.currency} {Number(q.amount).toLocaleString('en-US')} · {q.currency} → AED{' '}
                      {rateTrim(q.fx.aedPerUnit)} · locked {day(q.fx.rateDate)}
                    </span>
                  ) : null}
                </td>
                <td className="border-io-line border-b px-3 py-2">
                  <span className="inline-flex gap-1">
                    {FREIGHT_COMPONENTS.map((c) => {
                      const a = q.added.find((x) => x.component === c)
                      return (
                        <span
                          key={c}
                          title={a ? (a.usd ? `Added USD ${a.usd}` : 'Not priced') : 'Included'}
                          className={`rounded-io-tag border px-1 text-[11px] ${a ? 'border-io-line text-io-ink-3 line-through' : 'border-io-stroke'}`}
                        >
                          {FREIGHT_COMPONENT_LETTER[c]}
                        </span>
                      )
                    })}
                  </span>
                  {q.added.some((a) => a.basis === 'not_priced') ? (
                    <span className="text-io-ink-3 block text-[11px]">+ not priced</span>
                  ) : null}
                </td>
                <td
                  className={`border-io-line border-b px-3 py-2 tabular-nums ${q.expired ? 'text-io-bad' : ''}`}
                >
                  {q.validUntil ? `${q.expired ? 'expired ' : ''}${day(q.validUntil)}` : '—'}
                </td>
                <td className="border-io-line border-b px-3 py-2 text-right">
                  {q.status !== 'selected' && !q.bookedAt ? (
                    <SelectButton orderRef={v.ref} quoteId={q.id} />
                  ) : q.bookedAt ? (
                    'Booked'
                  ) : (
                    'Chosen'
                  )}
                </td>
              </tr>
            ))}
            {!v.quotes.length ? (
              <tr>
                <td colSpan={9} className="text-io-ink-2 px-3 py-3">
                  No freight quotes yet. Ask forwarders above, or record one that came in below.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        <p className="text-io-ink-3 m-0 text-[11.5px]">
          P pick-up · E export clearance · I insurance · C UAE customs · D delivery to site. Missing
          insurance priced at 0.3% of cargo value for comparison.
        </p>
        {v.quotes.length === 1 ? (
          <p className="text-io-ink-2 m-0 text-[12px]">Only one quote. Ask for another?</p>
        ) : null}
        {allLate ? (
          <p className="text-io-warn m-0 text-[12px]">
            Every quote arrives after the client’s date: propose a split (Suppliers › Split), or
            tell the client.
          </p>
        ) : null}
      </section>
      <div className="grid grid-cols-[minmax(0,1fr)_340px] gap-6">
        <Card eyebrow="Record a forwarder’s quote">
          <CaptureForm orderRef={v.ref} forwarders={forwarders} today={v.today} />
        </Card>
        <div className="flex flex-col gap-3">
          {chosen ? (
            <Card
              eyebrow={`${chosen.forwarder.split(/\s+/)[0]} · ${MODE_WORD[chosen.mode as keyof typeof MODE_WORD] ?? chosen.mode}`}
              pairs={[
                {
                  label: 'Arrives',
                  value: day(chosen.arrives),
                  ...(chosen.spareDays !== null
                    ? {
                        sub:
                          chosen.spareDays < 0
                            ? `late ${-chosen.spareDays} d`
                            : `${chosen.spareDays} days spare`,
                      }
                    : {}),
                },
                {
                  label: 'Budget',
                  value:
                    chosen.vsBudgetUsd === null
                      ? '—'
                      : Number(chosen.vsBudgetUsd) > 0
                        ? `Over budget USD ${Number(chosen.vsBudgetUsd).toLocaleString('en-US')}`
                        : 'Within budget',
                  ...(chosen.vsBudgetUsd !== null && Number(chosen.vsBudgetUsd) > 0
                    ? { emphasis: 'bad' as const }
                    : {}),
                },
                ...(chosen.margin
                  ? [
                      {
                        label: 'Margin',
                        value: `${chosen.margin.deltaPct !== null ? `${(Number(chosen.margin.pct) - Number(chosen.margin.deltaPct)).toFixed(1)}% → ` : ''}${Number(chosen.margin.pct).toFixed(1)}%`,
                        sub: chosen.margin.floorBreach ? 'below the 12% floor' : 'above 12% floor',
                        ...(chosen.margin.floorBreach ? { emphasis: 'bad' as const } : {}),
                      },
                    ]
                  : []),
              ]}
            >
              {chosen.bookedAt ? (
                <p className="text-io-ink-2 m-0 text-[12.5px]">Booked.</p>
              ) : (
                <BookButton
                  orderRef={v.ref}
                  quoteId={chosen.id}
                  label={`Book ${chosen.forwarder.split(/\s+/)[0]}`}
                  needsReason={!!chosen.margin?.floorBreach}
                  blocked={
                    v.pausedReason
                      ? 'Paused by the inspection hold'
                      : chosen.expired
                        ? 'The quote has expired'
                        : chosen.margin?.floorBreach && !isOwner
                          ? 'Below the floor: Krishan books'
                          : null
                  }
                />
              )}
            </Card>
          ) : (
            <Card eyebrow="Recommendation" text={v.recommended.reasons.join(' · ')} />
          )}
          {v.requests.length ? (
            <Card
              eyebrow="Requests"
              items={v.requests.map((r) => ({
                key: r.id,
                title: r.forwarder,
                right: `${REQUEST_WORD[r.status] ?? r.status}${r.replyBy && r.status === 'sent' ? ` · by ${day(r.replyBy)}` : ''}`,
              }))}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}
