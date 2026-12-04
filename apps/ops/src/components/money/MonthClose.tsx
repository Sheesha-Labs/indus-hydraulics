import { Card } from '@indus/ops-ui/card'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip } from '@indus/ops-ui/status'
import { T8Today } from '@indus/ops-ui/templates'
import type { MonthCloseView } from '../../server/money/month-close'
import MonthCloseControls from './MonthCloseControls'

/** Board 206 · Month close (S27-T06, T8 dashboard): four figures, per-order margins, the checklist. */
const aed = (v: string) => `AED ${Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`
const monthName = (p: string) =>
  new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
const prev = (p: string) => {
  const d = new Date(`${p}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() - 1)
  return d.toISOString().slice(0, 7)
}

export default function MonthClose({ v, isOwner }: { v: MonthCloseView; isOwner: boolean }) {
  const s = v.summary
  return (
    <T8Today
      variant="dashboard"
      header={
        <PageHeader
          crumb="Money"
          title={`Month close · ${monthName(v.period)}`}
          {...(isOwner && v.status !== 'closed'
            ? {
                actions: (
                  <MonthCloseControls
                    period={v.period}
                    packSent={!!v.packSentAt}
                    gaps={v.progress.total - v.progress.done}
                    accountantSet={v.accountantSet}
                  />
                ),
              }
            : {})}
        />
      }
      kpis={
        <>
          <Card eyebrow="Orders delivered" title={String(s.ordersDelivered)} />
          <Card eyebrow="Revenue" title={aed(s.revenueAed)} />
          <Card
            eyebrow="Margin"
            title={s.marginActual ? `${s.marginActual}%` : '—'}
            text={s.marginEstimate ? `vs ${s.marginEstimate}% estimate` : 'No estimate'}
          />
          <Card eyebrow="FX" title={aed(s.fxGainLossAed)} />
        </>
      }
    >
      <section data-built="money-close" aria-label="Checklist" className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Chip
            tone={v.progress.done === v.progress.total ? 'ok' : 'warn'}
            label={`${v.progress.done} of ${v.progress.total} done`}
          />
          {v.status === 'closed' ? (
            <Chip
              tone="n"
              label={`Closed${v.packSentAt ? ` · pack sent ${v.packSentAt.slice(0, 10)}` : ''}`}
            />
          ) : null}
          <a
            href={`/money/close/${prev(v.period)}`}
            className="io-focus rounded-io-tag text-io-ink-2 text-[12.5px] underline"
          >
            Previous month
          </a>
        </div>
        <Card
          items={v.checks.map((c) => ({
            key: c.key,
            title: c.label,
            ...(c.detail ? { sub: c.detail } : {}),
            right: <Chip tone={c.ok ? 'ok' : 'bad'} label={c.ok ? 'Done' : 'Open'} />,
          }))}
        />
      </section>
      <section aria-label="Orders delivered">
        <table className="bg-io-card border-io-line rounded-io-card w-full border-separate border-spacing-0 border text-[12.5px]">
          <thead>
            <tr className="text-io-ink-3 text-left text-[11px] tracking-wide uppercase">
              {['Order', 'Estimate', 'Actual', 'Δ'].map((h) => (
                <th key={h} className="border-io-line border-b px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.perOrder.map((o) => (
              <tr key={o.ref}>
                <td className="border-io-line border-b px-3 py-2">{o.ref}</td>
                <td className="border-io-line border-b px-3 py-2 tabular-nums">
                  {o.estimatePct ? `${o.estimatePct}%` : '—'}
                </td>
                <td className="border-io-line border-b px-3 py-2 tabular-nums">
                  {o.actualPct ? `${o.actualPct}%` : '—'}
                </td>
                <td
                  className={`border-io-line border-b px-3 py-2 tabular-nums ${o.deltaPts && Number(o.deltaPts) < 0 ? 'text-io-bad' : ''}`}
                >
                  {o.deltaPts ? `${o.deltaPts} pt` : '—'}
                </td>
              </tr>
            ))}
            {!s.perOrder.length ? (
              <tr>
                <td colSpan={4} className="text-io-ink-2 px-3 py-3">
                  No orders delivered this month.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        <p className="text-io-ink-3 m-0 mt-2 text-[12px]">
          {v.packSentAt
            ? `Month pack sent ${v.packSentAt.slice(0, 10)}: CSVs, the issued invoices and credit notes, zipped with its SHA-256.`
            : v.accountantSet
              ? 'The month pack holds the CSVs and the month’s issued invoices and credit notes; it goes from the system sender.'
              : 'Add the accountant’s address in Settings › Accounting before the month pack can go.'}
        </p>
      </section>
    </T8Today>
  )
}
